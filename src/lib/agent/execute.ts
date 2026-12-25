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
  let remainingMs = profile ? 420_000 : 120_000;
  const timeoutCtrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startedAt = 0;
  const armTimer = () => {
    clearTimeout(timer);
    if (timeoutCtrl.signal.aborted || cancel.aborted) return;
    startedAt = Date.now();
    timer = setTimeout(
      () => timeoutCtrl.abort(new DOMException("The operation timed out.", "TimeoutError")),
      Math.max(1, remainingMs),
    );
  };
  const pauseDeadline = async <T,>(wait: () => Promise<T>): Promise<T> => {
    clearTimeout(timer);
    if (startedAt) remainingMs = Math.max(1, remainingMs - (Date.now() - startedAt));
    startedAt = 0;
    try {
      return await wait();
    } finally {
      armTimer();
    }
  };
  armTimer();
  const signal = AbortSignal.any([cancel, timeoutCtrl.signal]);
  try {
    const data = await resolveSource(source);
    signal.throwIfAborted();
    const prior = chat.turns.findLast(
      (turn) =>
        (turn.source.projectId ?? "local-workspace") === (source.projectId ?? "local-workspace") &&
        turn.source.id === source.id &&
        (turn.source.storageKey ?? turn.source.id) === (source.storageKey ?? source.id) &&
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
      if (quality.result) {
        answer.figures = [
          { title: "Data quality profile", kind: "", result: quality.result, note: quality.text },
          ...(answer.figures ?? []),
        ].slice(0, 6);
      }
    } else if (research) {
      status(research.method + "…");
      answer = await study(data, research, signal);
    } else if (chart && prior?.answer.result && prior.answer.result.columns.length >= 2) {
      answer = {
        text: prior.answer.text,
        scope: prior.answer.scope,
        sql: prior.answer.sql,
        result: prior.answer.result,
        chart: chart[1]?.toLowerCase() ?? "bar",
      };
      if (prior.evidence?.engine) engine = prior.evidence.engine;
    } else {
      const direct =
        /^(select\s|preview(?: data)?$|summarize$|show schema$|check quality$|(?:create |show |make )?(?:a )?(?:dashboard|report)$)/i.test(
          question,
        );
      const planning = profile && !direct;
      if (planning) engine = profile.provider + " " + profile.model;
      const task = planning
        ? await plannedQuestion(
            data,
            question,
            profile,
            signal,
            (count) => {
              if (!signal.aborted) status("Planning · " + count + " characters");
            },
            pauseDeadline,
          )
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
  } finally {
    clearTimeout(timer);
  }
}
