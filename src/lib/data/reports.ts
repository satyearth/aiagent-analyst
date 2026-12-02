import type { Dataset, Project } from "./catalog";
import { readDataset } from "./catalog";
import { query, aggregate, recommend, statistics, numeric, temporal } from "./analytics";
import { identifier, table } from "./engine";
import { execute } from "./sql-run";
import { widgetResult } from "./boards";
import { executeWidgetQuery } from "./dashboard-engine";
import { runTechnique, techniqueConfigurations } from "./module7-techniques";
import { runViz } from "./visualization-source";
import { profile } from "./cleaning";
import type { Board } from "./board-types";
import type { Report, ReportPage, Section } from "./report-schema";

export type { Report, ReportPage, ReportVersion, Section } from "./report-schema";

export function freshReport(data: Dataset): Report {
  const page1Id = crypto.randomUUID();
  return {
    id: crypto.randomUUID(),
    title: `${data.name} report`,
    description: "",
    layout: "single",
    sections: [],
    pages: [{ id: page1Id, name: "Page 1", sections: [] }],
    activePageId: page1Id,
    pageSize: "a4",
    orientation: "portrait",
    margins: { top: 15, right: 15, bottom: 18, left: 15 },
    showPageNumbers: true,
    reportingPeriod: new Date().toISOString().slice(0, 7),
    freshnessNote: `Source: ${data.name} (${data.rowCount.toLocaleString()} rows · ${data.step?.label ?? "Original"})`,
    sourceDeps: [{ datasetId: data.id, version: data.storageKey ?? data.id }],
    updatedAt: Date.now(),
  };
}

export function getReportPages(report: Report): ReportPage[] {
  if (report.pages?.length) return report.pages;
  return [{ id: report.activePageId || "page-1", name: "Page 1", sections: report.sections }];
}

export function activeReportPage(report: Report): ReportPage {
  const pages = getReportPages(report);
  return pages.find(p => p.id === report.activePageId) ?? pages[0];
}

export function syncTopSections(report: Report, pages: ReportPage[], activePageId?: string): Report {
  const chosenId = activePageId ?? (pages.some(p => p.id === report.activePageId) ? report.activePageId : pages[0]?.id);
  return {
    ...report,
    pages,
    activePageId: chosenId,
    sections: pages.flatMap(p => p.sections),
    updatedAt: Date.now(),
  };
}

export function withActiveReportPage(report: Report, updater: (page: ReportPage) => ReportPage): Report {
  const pages = getReportPages(report);
  const active = activeReportPage(report);
  const nextPages = pages.map(p => (p.id === active.id ? updater(p) : p));
  return syncTopSections(report, nextPages, active.id);
}

export function resolveReportTokens(text: string, data: Dataset): string {
  return text
    .replaceAll("{dataset}", data.name)
    .replaceAll("{rows}", data.rowCount.toLocaleString())
    .replaceAll("{date}", new Date().toISOString().slice(0, 10))
    .replaceAll("{version}", data.step?.label ?? "Original");
}

function lineageLines(data: Dataset, all: Dataset[]): string[] {
  const steps: string[] = [];
  let item: Dataset | undefined = data;
  const visited = new Set<string>();
  while (item?.step && !visited.has(item.id)) {
    visited.add(item.id);
    steps.unshift(`${item.step.label} · ${item.step.affected} affected rows`);
    const parentId: string | undefined = item.parentId;
    item = all.find(x => x.id === parentId);
  }
  return steps;
}

export async function capture(
  data: Dataset,
  all: Dataset[],
  source: string,
  signal: AbortSignal,
  project?: Project,
  linked = true,
): Promise<Section> {
  const d = await readDataset(data.id);
  if (!d) throw new Error("Dataset is no longer available.");
  const section: Section = {
    id: crypto.randomUUID(),
    title: source,
    text: "",
    kind: "text",
    width: "full",
    align: "left",
    linked,
    sourceRef: source,
    refreshedAt: Date.now(),
  };
  const mapping = recommend(data);

  if (source === "Dataset summary") {
    section.text = `${data.name} contains ${data.rowCount.toLocaleString()} rows and ${data.columns.length} columns. Source format: ${data.format.toUpperCase()}.`;
  } else if (source === "KPI") {
    section.title = "Row count";
    section.kind = "kpi";
    section.result = await execute(data, "SELECT count(*) AS rows FROM dataset", signal);
  } else if (source === "Data table") {
    section.kind = "table";
    section.result = await query(data, `SELECT * FROM ${table(data.id)} LIMIT 25`);
    section.text = "First 25 rows, or all rows for smaller datasets.";
  } else if (source === "Recommended chart") {
    section.kind = mapping.kind;
    section.title = `${mapping.measure} by ${mapping.dimension}`;
    section.result = await aggregate(data, mapping, []);
  } else if (source === "Analytical findings") {
    const r = await statistics(data, mapping.measure, mapping.second, []);
    const cells = Object.fromEntries(r.columns.map((c, i) => [c, r.rows[0][i]]));
    section.text = `${mapping.measure}: ${cells.Numeric_count} finite numeric observations. Mean ${cells.Mean ?? "unavailable"}, median ${cells.Median ?? "unavailable"}. ${cells.IQR_outliers} observations fall outside the IQR fences.`;
  } else if (source === "Cleaning summary") {
    const steps = lineageLines(data, all);
    section.text = steps.join("\n") || "Original dataset. No cleaning steps recorded.";
  } else if (source === "Cover page") {
    section.kind = "cover";
    section.title = `${data.name} · Executive Report`;
    section.text = `Prepared locally on ${new Date().toLocaleDateString()} · ${data.rowCount.toLocaleString()} rows × ${data.columns.length} columns.`;
    section.pageBreakAfter = true;
  } else if (source === "Table of contents") {
    section.kind = "toc";
    section.title = "Table of Contents";
    section.text = "Automatically lists all report sections during preview and multi-page PDF generation.";
  } else if (source === "Executive summary") {
    section.kind = "executive_summary";
    section.title = "Executive Summary";
    const stats = await statistics(data, mapping.measure, mapping.second, []);
    const cells = Object.fromEntries(stats.columns.map((c, i) => [c, stats.rows[0][i]]));
    const topAgg = await aggregate(data, mapping, []);
    const leader = topAgg.rows[0] ? `${topAgg.rows[0][0] ?? "Top group"} (${topAgg.rows[0][1] ?? "—"})` : "No grouped leader";
    section.text = [
      `Dataset "${data.name}" records ${data.rowCount.toLocaleString()} entries across ${data.columns.length} fields.`,
      `Primary measure "${mapping.measure}" averages ${cells.Mean ?? "—"} (median ${cells.Median ?? "—"}) with ${cells.IQR_outliers ?? 0} IQR outlier(s).`,
      `Top segment by "${mapping.dimension}": ${leader}.`,
    ].join(" ");
    section.result = topAgg;
  } else if (source === "Methodology & Assumptions") {
    section.kind = "methodology";
    section.title = "Methodology & Assumptions";
    section.text = [
      "All calculations execute strictly inside your browser via DuckDB-Wasm and local Apache ECharts rendering.",
      "Summaries reflect all non-null rows in the active dataset version unless an explicit preview row limit is disclosed.",
      "Correlations and variances identify statistical patterns, not causal relationships.",
    ].join("\n");
    section.assumptions = "Zero external telemetry; CSV/Excel outputs guard spreadsheet formula prefixes.";
  } else if (source === "Data quality & cleaning audit") {
    section.kind = "audit";
    section.title = "Data Quality & Lineage Audit";
    const prof = await profile(data);
    signal.throwIfAborted();
    const steps = lineageLines(data, all);
    section.text = `Duplicates: ${prof.duplicates}. Lineage: ${steps.length ? steps.join(" -> ") : "Original uncleaned source"}.`;
    section.result = {
      columns: ["Column", "Missing", "Whitespace", "1.5×IQR Outliers"],
      rows: prof.columns.map(c => [c.name, String(c.absent), String(c.whitespace), String(c.outliers)]),
    };
  } else if (source === "Comparative actual vs target") {
    const nums = data.columns.filter(c => numeric(c.type));
    const dim = data.columns.find(c => !numeric(c.type) && !temporal(c.type)) ?? data.columns[0];
    const actualCol = nums[0];
    const targetCol = nums[1];
    section.kind = "table";
    if (actualCol && targetCol && dim) {
      section.title = `${actualCol.name} vs ${targetCol.name} by ${dim.name}`;
      section.result = await execute(
        data,
        `SELECT ${identifier(dim.name)} AS Dimension, SUM(${identifier(actualCol.name)}) AS Actual, SUM(${identifier(targetCol.name)}) AS Target, SUM(${identifier(actualCol.name)}) - SUM(${identifier(targetCol.name)}) AS Variance FROM dataset GROUP BY 1 ORDER BY Actual DESC LIMIT 25`,
        signal,
      );
      section.text = "Grouped actual-versus-target variance across matched rows.";
    } else {
      section.title = `Comparative breakdown by ${mapping.dimension}`;
      section.result = await aggregate(data, mapping, []);
      section.text = "Dataset contains fewer than two numeric columns; displaying grouped metric breakdown.";
    }
  } else if (source === "Pivot summary") {
    section.kind = "pivot";
    section.title = `Pivot summary · ${mapping.measure} by ${mapping.dimension}`;
    section.result = await aggregate(data, mapping, []);
  } else if (source === "Conclusion") {
    section.kind = "conclusion";
    section.title = "Key Takeaways & Next Steps";
    section.text = `Review highlighted variances and outlier segments in "${data.name}", verify data freshness before distribution, and archive a timestamped snapshot or Portable Report JSON if sharing reproducibility.`;
  } else if (source === "Divider") {
    section.kind = "divider";
    section.title = "";
    section.text = "";
  } else if (source === "Page break") {
    section.kind = "page_break";
    section.title = "Page break";
    section.text = "";
    section.pageBreakAfter = true;
  } else if (source.startsWith("query:")) {
    const saved = d.queries?.saved.find(q => q.id === source.slice(6));
    if (!saved) throw new Error("Saved query is unavailable.");
    section.title = saved.name;
    section.kind = "table";
    section.result = await execute(data, saved.sql, signal);
  } else if (source.startsWith("viz:")) {
    const viz = project?.visualizations?.items.find(v => v.id === source.slice(4));
    if (!viz || !project) throw new Error("Saved visualization is unavailable.");
    const vizOut = await runViz(viz.config, all, project, [], signal);
    section.title = viz.config.title || "Visualization";
    section.kind = viz.config.kind === "funnel" || viz.config.kind === "treemap" || viz.config.kind === "heatmap" || viz.config.kind === "scatter" || viz.config.kind === "pie" || viz.config.kind === "donut" || viz.config.kind === "line" || viz.config.kind === "area" ? viz.config.kind : "bar";
    section.result = vizOut.result;
    section.text = viz.config.subtitle || viz.config.description || `Module 9 visualization (${viz.config.kind}).`;
  } else if (source.startsWith("technique:")) {
    const name = source.slice(10);
    const saved = techniqueConfigurations(data).find(t => t.name === name);
    if (!saved) throw new Error("Saved Module 7 analytical configuration not found.");
    const res = await runTechnique(data, saved.filters, saved.config, signal);
    section.title = `${saved.name} (${saved.config.technique})`;
    section.kind = res.chart;
    section.result = res.chartRows ?? res.result;
    section.text = res.note;
  } else {
    const board = d.boards?.items.find(b => b.widgets.some(w => `widget:${w.id}` === source));
    const w = board?.widgets.find(w => `widget:${w.id}` === source);
    if (!w || !board) throw new Error("Widget is unavailable.");
    section.title = w.title || w.mapping.measure;
    section.kind = w.mapping.kind;
    section.color = w.color;
    section.labels = w.labels;
    if (w.widgetType || w.visualization || w.modelMeasureId || w.analysisId || w.nestedFilters?.length) {
      const out = await executeWidgetQuery({
        data,
        datasets: all,
        project,
        widget: w,
        filters: board.filters,
        savedQueries: d.queries?.saved ?? [],
        signal,
      });
      section.result = out.result;
      section.text = out.notes.join(" ");
    } else {
      section.result = await widgetResult(data, w, board.filters, d.queries?.saved.find(q => q.id === w.queryId));
    }
  }
  signal.throwIfAborted();
  return section;
}

export async function refreshLinkedSections(
  data: Dataset,
  all: Dataset[],
  report: Report,
  signal: AbortSignal,
  project?: Project,
): Promise<Report> {
  const pages = getReportPages(report);
  const nextPages: ReportPage[] = [];
  for (const page of pages) {
    const nextSections: Section[] = [];
    for (const sec of page.sections) {
      if (sec.linked && sec.sourceRef) {
        try {
          const fresh = await capture(data, all, sec.sourceRef, signal, project, true);
          nextSections.push({ ...sec, result: fresh.result, text: fresh.text || sec.text, refreshedAt: Date.now() });
          continue;
        } catch {
          // Keep existing snapshot if dependency missing, update freshness warning below
        }
      }
      nextSections.push(sec);
    }
    nextPages.push({ ...page, sections: nextSections });
  }
  return {
    ...syncTopSections(report, nextPages),
    freshnessNote: `Refreshed at ${new Date().toLocaleTimeString()} · ${data.name} (${data.rowCount.toLocaleString()} rows)`,
  };
}

export interface ReportTemplateDef {
  id: string;
  label: string;
  requiredRoles: { key: "measure" | "dimension" | "target" | "date"; label: string; numericOnly?: boolean; optional?: boolean }[];
}

export const BUSINESS_REPORT_TEMPLATES: ReportTemplateDef[] = [
  { id: "sales", label: "Sales Performance Report", requiredRoles: [{ key: "measure", label: "Sales / Revenue", numericOnly: true }, { key: "dimension", label: "Region / Category" }, { key: "target", label: "Target / Quota", numericOnly: true, optional: true }] },
  { id: "finance", label: "Finance & Variance Report", requiredRoles: [{ key: "measure", label: "Actual Amount", numericOnly: true }, { key: "target", label: "Budget / Cost", numericOnly: true, optional: true }, { key: "dimension", label: "Department / Account" }] },
  { id: "hr", label: "Human Resources Report", requiredRoles: [{ key: "measure", label: "Compensation / Headcount", numericOnly: true }, { key: "dimension", label: "Department / Role" }] },
  { id: "marketing", label: "Marketing Campaign Report", requiredRoles: [{ key: "measure", label: "Conversions / Spend", numericOnly: true }, { key: "dimension", label: "Channel / Campaign" }] },
  { id: "ecommerce", label: "E-commerce Merchandising Report", requiredRoles: [{ key: "measure", label: "Order Value / Units", numericOnly: true }, { key: "dimension", label: "Product / Category" }] },
  { id: "education", label: "Education Outcomes Report", requiredRoles: [{ key: "measure", label: "Score / Attendance", numericOnly: true }, { key: "dimension", label: "Course / Program" }] },
  { id: "healthcare", label: "Healthcare Operations Report", requiredRoles: [{ key: "measure", label: "Cost / Wait / Volume", numericOnly: true }, { key: "dimension", label: "Facility / Department" }] },
  { id: "inventory", label: "Inventory Health Report", requiredRoles: [{ key: "measure", label: "Stock / Value", numericOnly: true }, { key: "dimension", label: "SKU / Warehouse" }] },
  { id: "supply", label: "Supply Chain Logistics Report", requiredRoles: [{ key: "measure", label: "Lead Time / Freight", numericOnly: true }, { key: "dimension", label: "Supplier / Route" }] },
  { id: "customer", label: "Customer Analytics Report", requiredRoles: [{ key: "measure", label: "Spend / LTV", numericOnly: true }, { key: "dimension", label: "Segment / Tier" }] },
];

export async function buildBusinessTemplateReport(
  data: Dataset,
  all: Dataset[],
  templateId: string,
  mappings: Record<string, string>,
  signal: AbortSignal,
): Promise<Report> {
  const tpl = BUSINESS_REPORT_TEMPLATES.find(t => t.id === templateId);
  if (!tpl) throw new Error("Unknown business report template.");
  for (const role of tpl.requiredRoles) {
    const col = mappings[role.key];
    if (!col && !role.optional) throw new Error(`Select a column for "${role.label}".`);
    if (col && !data.columns.some(c => c.name === col)) throw new Error(`Mapped column "${col}" does not exist.`);
  }
  const mCol = mappings.measure;
  const dCol = mappings.dimension;
  const tCol = mappings.target;

  const summarySec = await capture(data, all, "Executive summary", signal);
  const kpiRes = await execute(
    data,
    `SELECT count(*) AS rows, SUM(${identifier(mCol)}) AS total_${identifier(mCol).slice(1, -1)}, AVG(${identifier(mCol)}) AS avg_${identifier(mCol).slice(1, -1)} FROM dataset`,
    signal,
  );
  const chartRes = await execute(
    data,
    `SELECT ${identifier(dCol)}, SUM(${identifier(mCol)}) AS metric FROM dataset GROUP BY 1 ORDER BY metric DESC LIMIT 20`,
    signal,
  );
  const sections: Section[] = [
    { id: crypto.randomUUID(), title: `${tpl.label} · ${data.name}`, text: `Generated from ${data.name} (${data.rowCount.toLocaleString()} rows).`, kind: "cover", width: "full", pageBreakAfter: false },
    summarySec,
    { id: crypto.randomUUID(), title: `Total ${mCol}`, text: `Aggregated across all ${data.rowCount.toLocaleString()} records.`, kind: "kpi", result: { columns: [`Total ${mCol}`], rows: [[kpiRes.rows[0]?.[1] ?? "0"]] }, width: "half" },
    { id: crypto.randomUUID(), title: `Average ${mCol}`, text: `Mean per record.`, kind: "kpi", result: { columns: [`Average ${mCol}`], rows: [[kpiRes.rows[0]?.[2] ?? "0"]] }, width: "half" },
    { id: crypto.randomUUID(), title: `${mCol} by ${dCol}`, text: `Top categories ranked by ${mCol}.`, kind: "bar", result: chartRes, width: "full", labels: true },
  ];
  if (tCol) {
    const varRes = await execute(
      data,
      `SELECT ${identifier(dCol)} AS Segment, SUM(${identifier(mCol)}) AS Actual, SUM(${identifier(tCol)}) AS Target, SUM(${identifier(mCol)}) - SUM(${identifier(tCol)}) AS Variance FROM dataset GROUP BY 1 ORDER BY Variance DESC LIMIT 20`,
      signal,
    );
    sections.push({ id: crypto.randomUUID(), title: `Actual (${mCol}) vs Target (${tCol})`, text: "Variance breakdown by segment.", kind: "table", result: varRes, width: "full" });
  }
  sections.push(await capture(data, all, "Methodology & Assumptions", signal));

  const base = freshReport(data);
  const p1: ReportPage = { id: base.activePageId!, name: tpl.label.replace(" Report", ""), sections };
  return {
    ...base,
    title: `${tpl.label} — ${data.name.replace(/\.[^.]+$/, "")}`,
    description: `Validated ${tpl.label.toLowerCase()} template using mapped fields (${mCol} by ${dCol}).`,
    pages: [p1],
    sections,
    tags: [tpl.id, "template"],
  };
}

export async function generateAutoReport(
  data: Dataset,
  all: Dataset[],
  project: Project | undefined,
  signal: AbortSignal,
  mode: "executive" | "quality" | "statistical" | "comparative" = "executive",
  board?: Board,
): Promise<Report> {
  const base = freshReport(data);
  const sections: Section[] = [];

  if (board) {
    sections.push(await capture(data, all, "Cover page", signal));
    sections[0].title = `${board.name} · Dashboard Report`;
    for (const w of board.widgets.filter(x => !x.hidden)) {
      if (w.widgetType === "slicer" || w.widgetType === "nav") continue;
      const out = await executeWidgetQuery({
        data,
        datasets: all,
        project,
        widget: w,
        filters: board.filters,
        savedQueries: data.queries?.saved ?? [],
        signal,
      });
      sections.push({
        id: crypto.randomUUID(),
        title: w.title || w.mapping.measure,
        text: out.notes.join(" "),
        kind: w.widgetType === "kpi" ? "kpi" : w.widgetType === "table" || w.widgetType === "pivot" ? "table" : (w.mapping.kind || "bar"),
        result: out.result,
        color: w.color,
        labels: w.labels,
        linked: true,
        sourceRef: `widget:${w.id}`,
        refreshedAt: Date.now(),
      });
    }
    sections.push(await capture(data, all, "Methodology & Assumptions", signal));
    const page1: ReportPage = { id: base.activePageId!, name: board.name, sections };
    return { ...base, title: `${board.name} Report`, description: `Generated from Dashboard "${board.name}".`, pages: [page1], sections };
  }

  if (mode === "quality") {
    sections.push(await capture(data, all, "Data quality & cleaning audit", signal));
    sections.push(await capture(data, all, "Cleaning summary", signal));
    sections.push(await capture(data, all, "Methodology & Assumptions", signal));
  } else if (mode === "statistical") {
    sections.push(await capture(data, all, "KPI", signal));
    sections.push(await capture(data, all, "Analytical findings", signal));
    sections.push(await capture(data, all, "Recommended chart", signal));
    sections.push(await capture(data, all, "Methodology & Assumptions", signal));
  } else if (mode === "comparative") {
    sections.push(await capture(data, all, "Comparative actual vs target", signal));
    sections.push(await capture(data, all, "Recommended chart", signal));
    sections.push(await capture(data, all, "Conclusion", signal));
  } else {
    sections.push(await capture(data, all, "Executive summary", signal));
    sections.push(await capture(data, all, "KPI", signal));
    sections.push(await capture(data, all, "Recommended chart", signal));
    sections.push(await capture(data, all, "Analytical findings", signal));
    sections.push(await capture(data, all, "Data quality & cleaning audit", signal));
    sections.push(await capture(data, all, "Conclusion", signal));
  }

  const page1: ReportPage = { id: base.activePageId!, name: "Page 1", sections };
  const labelMap = {
    executive: "Executive Summary",
    quality: "Data Quality Audit",
    statistical: "Statistical Summary",
    comparative: "Comparative Variance",
  };
  return {
    ...base,
    title: `${labelMap[mode]} — ${data.name.replace(/\.[^.]+$/, "")}`,
    description: `Automatically generated ${labelMap[mode].toLowerCase()} from ${data.name}.`,
    pages: [page1],
    sections,
  };
}
