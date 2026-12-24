import { methods, type Method, type Study } from "@/lib/analytics/research";
import { plan, type Profile } from "@/lib/ai/client";
import { baseURL } from "@/lib/ai/provider";
import type { Dataset } from "@/lib/storage/catalog";

export async function plannedQuestion(
  data: Dataset,
  question: string,
  profile: Profile,
  signal: AbortSignal,
  progress: (count: number) => void,
): Promise<{ question: string; chart: boolean; study?: Study }> {
  const local = profile.provider === "WebLLM";
  const fields = data.columns
    .filter(
      (c) =>
        local ||
        !/name|address|password|secret|token|email|phone|ssn|passport|account|credit|mobile|birth/i.test(
          c.name,
        ),
    )
    .slice(0, 64)
    .map(({ name, type }) => ({ name, type }));
  const studies = Object.fromEntries(
    Object.entries(methods).filter(([name]) => !name.startsWith("One-sample")),
  );
  const prompt = JSON.stringify({ question, fields, studies });
  if (prompt.length > 12000) throw new Error("Shorten the question or use local SQL.");
  const destination = local
    ? "WebLLM on this device (initial download may exceed 300 MB)"
    : baseURL(profile) + " · " + profile.model;
  signal.throwIfAborted();
  if (
    !confirm(
      "Plan this request with " +
        destination +
        "?\nProvider fees may apply. Review the exact user message below.\n\n" +
        prompt,
    )
  ) {
    throw new Error("Planning cancelled.");
  }
  const proposal = await plan(profile, prompt, signal, progress);
  signal.throwIfAborted();
  if (proposal.tool === "study") {
    const method = proposal.method as Method;
    const selected = proposal.fields ?? [];
    if (
      !Object.hasOwn(studies, method) ||
      selected.length !== methods[method].length ||
      !selected.every((name) => fields.some((field) => field.name === name))
    ) {
      throw new Error("The proposed analysis needs valid fields. Choose them in Data tools.");
    }
    const roles = selected.map((name, i) => methods[method][i] + " · " + name);
    if (!confirm(["Run " + method + " locally?", ...roles].join("\n")))
      throw new Error("Analysis cancelled.");
    return { question, chart: false, study: { method, fields: selected } };
  }
  if (proposal.tool === "sql" || proposal.tool === "chart") {
    if (!/^select\s/i.test(proposal.sql)) throw new Error("Expected a SELECT query.");
    if (!confirm("Run this query locally on " + data.name + "?\n\n" + proposal.sql))
      throw new Error("Query cancelled.");
    return { question: proposal.sql, chart: proposal.tool === "chart" };
  }
  return { question: proposal.tool, chart: false };
}
