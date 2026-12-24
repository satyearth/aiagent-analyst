import type { Attachment, Chat, Turn } from "@/lib/storage/chats";
import type { Profile } from "@/lib/ai/client";
import { study, type Study } from "@/lib/analytics/research";
import { analyze, resolveSource, type Answer } from "./analyze";
import { plannedQuestion } from "./planner";

type Request = {
  chat: Chat;
  source: Attachment;
  question: string;
  research?: Study;
  profile?: Profile;
  cancel: AbortSignal;
  status: (message: string) => void;
};

function verify(answer: Answer) {
  const results = [answer.result, ...(answer.figures ?? []).map((figure) => figure.result)];
  for (const result of results) {
    if (!result) continue;
    if (result.rows.length > 5000 || result.rows.some((row) => row.length !== result.columns.length)) {
      throw new Error("The result was incomplete or too large. Narrow the selection.");
    }
  }
  if (JSON.stringify(answer).length > 4000000) throw new Error("Narrow the query to save a smaller result.");
}

export async function execute({
  chat,
  source,
  question,
  research,
  profile,
  cancel,
  status,
}: Request): Promise<Turn> {
  const deadline = AbortSignal.timeout(((profile?.timeout ?? 60) + 60) * 1000);
  const signal = AbortSignal.any([cancel, deadline]);
  const data = await resolveSource(source);
  signal.throwIfAborted();
  const prior = chat.turns.findLast(
    (turn) =>
      turn.source.projectId === source.projectId &&
      turn.source.id === source.id &&
      turn.source.storageKey === source.storageKey &&
      turn.answer.result,
  );
  const chart = question.match(
    /^(?:show |make )?(?:a )?(bar|line|pie|area|donut|scatter)?\s*(?:chart|plot|graph)(?: it| this| that)?$/i,
  );
  let answer: Answer;
  let engine = "Offline";
  if (!research && /^(?:summarize|summary) (?:and|with) (?:check )?quality$/i.test(question)) {
    status("Checking quality…");
    const quality = await analyze(data, "quality", signal);
    status("Computing workbook metrics…");
    answer = await analyze(data, "summary", signal);
    answer.text = quality.text + "\n\n" + answer.text;
  } else if (research) {
    status(research.method + "…");
    answer = await study(data, research, signal);
  } else if (chart && prior?.answer.result) {
    answer = { ...prior.answer, chart: chart[1]?.toLowerCase() ?? "bar" };
  } else {
    const direct =
      /^(select\s|preview(?: data)?$|summarize$|show schema$|check quality$|(?:create |show |make )?(?:a )?(?:dashboard|report)$)/i.test(
        question,
      );
    const planning = profile && !direct;
    if (planning) engine = profile.provider + " " + profile.model;
    const task = planning
      ? await plannedQuestion(data, question, profile, signal, (count) => {
          if (!signal.aborted) status("Planning · " + count + " characters");
        })
      : { question, chart: false };
    signal.throwIfAborted();
    status(/^select\s/i.test(task.question) ? "Running local SQL…" : "Analyzing…");
    research = task.study;
    answer = research
      ? await study(data, research, signal)
      : await analyze(data, task.question, signal, !!planning);
    if (task.chart && answer.result && answer.result.columns.length >= 2) answer.chart = "bar";
  }
  signal.throwIfAborted();
  verify(answer);
  await resolveSource(source);
  signal.throwIfAborted();
  return {
    question,
    source,
    answer,
    pinned: !!answer.figures,
    study: research,
    evidence: { id: crypto.randomUUID(), at: Date.now(), engine, sourceRows: data.rowCount },
  };
}
