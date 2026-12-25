import { offlineQuery } from "./offline";
import { query, type Result } from "@/lib/analytics/analytics";
import { compileSelect } from "@/lib/database/select";
import { listAllCatalogWorkbooks, readDataset, type Dataset } from "@/lib/storage/catalog";
import type { Attachment } from "@/lib/storage/chats";

export type Answer = {
  text: string;
  scope?: string;
  versions?: Attachment[];
  figures?: { title: string; kind: string; result: Result; note: string }[];
  result?: Result;
  sql?: string;
  route?: string;
  chart?: string;
};

const home = "local-workspace";

export async function resolveSource(source: Attachment) {
  const data = await readDataset(source.id);
  if (
    !data ||
    (data.projectId ?? home) !== (source.projectId ?? home) ||
    (data.storageKey ?? data.id) !== (source.storageKey ?? source.id)
  ) {
    throw new Error("The attached version is unavailable. Attach the current version to continue.");
  }
  return data;
}

export async function analyze(
  data: Dataset,
  question: string,
  signal: AbortSignal,
  generated = false,
): Promise<Answer> {
  signal.throwIfAborted();
  const planned = /^select\s/i.test(question) ? undefined : offlineQuery(data.columns, question);
  if (planned || /^select\s/i.test(question)) {
    question = planned?.sql ?? question;
    const sql = compileSelect(data, question, undefined, false, generated);
    const result = await query(data, sql, signal);
    return {
      text:
        (planned?.assumption ?? "") +
        "Query result · " +
        result.rows.length +
        (result.rows.length === 1 ? " row" : " rows") +
        (result.rows.length === 500 ? " (display limit reached)" : ""),
      result,
      sql: question,
      chart: planned?.chart,
    };
  }
  if (/^preview(?: data)?$/i.test(question)) {
    const { page } = await import("@/lib/database/engine");
    signal.throwIfAborted();
    const preview = await page(data, { offset: 0, limit: 25, filters: [], search: "", sorting: [] });
    signal.throwIfAborted();
    return {
      text: "First 25 rows of the attached version.",
      route: "preview",
      result: { columns: data.columns.map((c) => c.name), rows: preview.rows },
    };
  }
  if (/\b(clean|fix|duplicates?|quality)\b/i.test(question)) {
    const { computeDeepProfile } = await import("@/lib/cleaning/profiling");
    signal.throwIfAborted();
    const profile = await computeDeepProfile(data);
    signal.throwIfAborted();
    return {
      text:
        profile.duplicates +
        " duplicate rows · " +
        profile.emptyRows +
        " empty rows. Review proposed changes before applying them.",
      route: "clean",
      result: {
        columns: ["Column", "Type", "Missing", "Distinct", "Whitespace", "Outliers", "Min", "Max"],
        rows: profile.columns.map((c) => [
          c.name,
          c.type,
          String(c.absent),
          String(c.unique),
          String(c.whitespace),
          String(c.outliers),
          c.min ?? null,
          c.max ?? null,
        ]),
      },
    };
  }
  if (/\b(dashboard|report|summary|summarize|insights?)\b/i.test(question)) {
    const { computeWorkbookAnalysis, activeProjectTables } = await import(
      "@/lib/analytics/workbook-analytics"
    );
    const { projects, allDatasets } = await listAllCatalogWorkbooks();
    const dataProjectId = data.projectId ?? home;
    const project = projects.find((p) => p.id === dataProjectId);
    const datasets = allDatasets.filter((d) => (d.projectId ?? home) === dataProjectId);
    const scope = activeProjectTables(data, datasets);
    const filters = (scope[0]?.beginnerDashboard ?? data.beginnerDashboard)?.filters;
    signal.throwIfAborted();
    const analysis = await computeWorkbookAnalysis(
      data,
      datasets,
      project?.model?.relationships ?? [],
      undefined,
      filters,
    );
    signal.throwIfAborted();
    await Promise.all(scope.map(resolveSource));
    signal.throwIfAborted();
    const context = scope.map((d) => d.name + " · " + d.id.slice(0, 6)).join(", ");
    const report = /report/i.test(question);
    const detail = report || /dashboard/i.test(question);
    const narrative = analysis.insights.slice(0, detail ? 5 : 1);
    if (report && analysis.limitations.length)
      narrative.push("Limitations · " + analysis.limitations.join(" "));
    const figures = detail
      ? analysis.charts.slice(0, 6).map((chart) => ({
          title: chart.title,
          kind: chart.mapping.kind,
          result: chart.result,
          note: chart.finding ?? chart.note,
        }))
      : undefined;
    return {
      text: narrative.join("\n\n") || "Workbook summary",
      figures,
      versions: scope.map(({id, projectId, storageKey, name}) => ({id, projectId, storageKey, name})),
      scope: context + (filters ? " · Filters " + JSON.stringify(filters) : " · All rows"),
      result: { columns: ["Metric", "Value"], rows: analysis.kpis.map((k) => [k.title, String(k.value)]) },
      route: /report/i.test(question) ? "report" : "dashboard",
    };
  }
  if (/\b(schema|columns?|rows?|shape|describe|fields?)\b/i.test(question)) {
    return {
      text: data.rowCount.toLocaleString() + " rows · " + data.columns.length + " columns",
      result: { columns: ["Column", "Type"], rows: data.columns.map((c) => [c.name, c.type]) },
    };
  }
  return {
    text: "Choose Data tools for statistics and forecasts, or ask for a total or average by an exact column name. You can also enter a SELECT query using FROM dataset.",
  };
}
