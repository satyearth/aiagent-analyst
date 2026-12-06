import type { Dataset } from "./catalog";
import type { Result } from "./analytics";
import { database, ensureTable, identifier, table, type PageOptions, previewSource } from "./engine";
import { compileSelect } from "./select";
import { buildChartOption } from "./chart-option";
import { chartFont, paperChart } from "./chart-theme";
import { exportTrustedQuery } from "./export";
import { multiSheetWorkbookExport, type WorkbookSheetSpec } from "./xlsx";
import { getReportPages, type Report } from "./reports";
import { validatePortableReport, type PortableReport } from "./report-schema";

export async function exportReportWorkbook(
  data: Dataset,
  allDatasets: Dataset[],
  report: Report,
  signal: AbortSignal,
  progress?: (s: string) => void,
): Promise<Blob> {
  const sheets: WorkbookSheetSpec[] = [];
  const pages = getReportPages(report);

  // 1. Summary & KPIs
  const summaryRows: (string | null)[][] = [
    ["Report Title", report.title],
    ["Description", report.description],
    ["Dataset", data.name],
    ["Rows", String(data.rowCount)],
    ["Columns", String(data.columns.length)],
    ["Freshness", report.freshnessNote ?? "Local active version"],
    ["Assumptions", report.assumptions ?? "Processed locally via DuckDB-Wasm"],
  ];
  for (const p of pages) {
    for (const s of p.sections) {
      if (s.kind === "kpi" && s.result?.rows[0]) {
        summaryRows.push([`KPI · ${s.title}`, s.result.rows[0][0]]);
      }
    }
  }
  sheets.push({
    name: "Executive Summary",
    columns: ["Metric / Property", "Value"],
    rows: summaryRows,
    types: ["VARCHAR", "VARCHAR"],
    freezeHeader: true,
    autoFilter: true,
  });

  // 2. Active Clean/Dataset Table (bounded safely at Excel 1M rows; typically full dataset for reports)
  await ensureTable(data);
  signal.throwIfAborted();
  const conn = await (await database()).connect();
  try {
    progress?.("Reading dataset rows for multi-sheet workbook…");
    const stream = await conn.send(`SELECT COLUMNS(*)::VARCHAR FROM ${table(data.id)} LIMIT 1048575`, true);
    const dataRows: (string | null)[][] = [];
    for await (const batch of stream) {
      signal.throwIfAborted();
      const vectors = data.columns.map((_, idx) => batch.getChildAt(idx)!);
      for (let r = 0; r < batch.numRows; r++) {
        dataRows.push(vectors.map(v => v.get(r) as string | null));
      }
    }
    sheets.push({
      name: "Clean Data",
      columns: data.columns.map(c => c.name),
      rows: dataRows,
      types: data.columns.map(c => c.type),
      freezeHeader: true,
      autoFilter: true,
    });
  } finally {
    await conn.close();
  }

  // 3. Report Sections & Chart Data Tables
  let chartIdx = 1;
  for (const p of pages) {
    for (const s of p.sections) {
      if (s.result && s.result.columns.length && s.result.rows.length) {
        sheets.push({
          name: `${chartIdx++}. ${s.title || s.kind}`,
          columns: s.result.columns,
          rows: s.result.rows,
          freezeHeader: true,
          autoFilter: true,
        });
      }
    }
  }

  // 4. Lineage & Audit
  const lineage: (string | null)[][] = [];
  let cur: Dataset | undefined = data;
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    lineage.push([cur.name, cur.format, String(cur.rowCount), cur.step?.label ?? "Original source", String(cur.step?.affected ?? 0)]);
    cur = cur.parentId ? allDatasets.find(x => x.id === cur!.parentId) : undefined;
  }
  sheets.push({
    name: "Lineage & Audit",
    columns: ["Dataset", "Format", "Rows", "Step", "Affected"],
    rows: lineage,
    freezeHeader: true,
    autoFilter: true,
  });

  progress?.(`Packing ${sheets.length} worksheets…`);
  return multiSheetWorkbookExport(sheets, signal);
}

export async function exportChartSectionAsset(
  result: Result,
  kind: string,
  format: "png" | "jpeg" | "svg",
  color?: string,
  labels?: boolean,
): Promise<Blob> {
  const ec = await import("echarts");
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:860px;height:420px;pointer-events:none;background:#ffffff;";
  document.body.appendChild(host);
  const chart = ec.init(host, undefined, { renderer: format === "svg" ? "svg" : "canvas", devicePixelRatio: 2 });
  try {
    chart.setOption({ ...buildChartOption(result, kind, paperChart, color, labels), backgroundColor: paperChart.surface }, true);
    if (format === "svg") {
      const svgEl = host.querySelector("svg");
      const markup = svgEl ? new XMLSerializer().serializeToString(svgEl) : "";
      return new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
    }
    const url = chart.getDataURL({ type: format, pixelRatio: 2, backgroundColor: "#ffffff" });
    return await (await fetch(url)).blob();
  } finally {
    chart.dispose();
    host.remove();
  }
}

export async function exportReportPng(data: Dataset, report: Report): Promise<Blob> {
  const pages = getReportPages(report);
  const firstPage = pages[0];
  const sections = firstPage?.sections ?? [];
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = Math.max(480, 180 + sections.length * 140);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = report.theme?.background ?? "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = report.theme?.palette?.[0] ?? "#5148c3";
  ctx.fillRect(48, 36, canvas.width - 96, 6);
  ctx.fillStyle = report.theme?.text ?? paperChart.text;
  ctx.font = `650 30px ${chartFont()}`;
  ctx.fillText(report.title || `${data.name} Report`, 48, 86);
  ctx.fillStyle = "#596479";
  ctx.font = `16px ${chartFont()}`;
  ctx.fillText(`${data.name} · ${data.rowCount.toLocaleString()} rows · ${sections.length} section(s)`, 48, 114);

  let y = 160;
  for (const s of sections) {
    ctx.strokeStyle = "#dde1eb";
    ctx.strokeRect(48, y, canvas.width - 96, 115);
    ctx.fillStyle = report.theme?.text ?? paperChart.text;
    ctx.font = `650 20px ${chartFont()}`;
    ctx.fillText(s.title.slice(0, 70), 68, y + 34);
    ctx.fillStyle = "#4b5563";
    ctx.font = `15px ${chartFont()}`;
    const summary = s.kind === "kpi" && s.result?.rows[0] ? `${s.result.columns[0]} = ${s.result.rows[0][0]}` : (s.text || `${s.result?.rows.length ?? 0} result row(s)`).slice(0, 110);
    ctx.fillText(summary, 68, y + 72);
    y += 132;
  }

  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error("PNG encoding failed."))), "image/png"),
  );
}

export async function exportPortableReportJson(data: Dataset, report: Report, includeData: boolean): Promise<Blob> {
  const payload: PortableReport = {
    version: 1,
    app: "cleanlytics-report",
    exportedAt: Date.now(),
    sourceDatasetName: data.name,
    report,
  };
  if (includeData) {
    await ensureTable(data);
    const conn = await (await database()).connect();
    try {
      const stream = await conn.send(`SELECT COLUMNS(*)::VARCHAR FROM ${table(data.id)} LIMIT 5000`, true);
      const rows: (string | null)[][] = [];
      for await (const batch of stream) {
        const vecs = data.columns.map((_, i) => batch.getChildAt(i)!);
        for (let r = 0; r < batch.numRows; r++) rows.push(vecs.map(v => v.get(r) as string | null));
      }
      payload.embeddedData = {
        columns: data.columns,
        rows,
        truncated: data.rowCount > rows.length,
        totalRows: data.rowCount,
      };
    } finally {
      await conn.close();
    }
  }
  validatePortableReport(payload);
  return new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
}

export async function exportScopedDataset(
  data: Dataset,
  opts: {
    format: "csv" | "tsv" | "json" | "parquet" | "xlsx";
    columns?: string[];
    startRow?: number;
    endRow?: number;
    pageOptions?: PageOptions;
    statement?: string;
    signal: AbortSignal;
    progress: (s: string) => void;
  },
): Promise<Blob> {
  await ensureTable(data);
  opts.signal.throwIfAborted();
  const chosenCols = opts.columns?.length ? opts.columns.filter(c => data.columns.some(dc => dc.name === c)) : data.columns.map(c => c.name);
  const proj = chosenCols.map(identifier).join(", ");
  let baseSql = opts.statement
    ? compileSelect(data, opts.statement)
    : opts.pageOptions
      ? `SELECT ${proj}${previewSource(data, opts.pageOptions).ordered.replace(/^FROM/, "FROM")}`
      : `SELECT ${proj} FROM ${table(data.id)}`;
  if (!opts.statement && opts.pageOptions) {
    baseSql = `SELECT ${proj} FROM (${`SELECT *${previewSource(data, opts.pageOptions).ordered}`}) AS filtered_view`;
  }
  if (typeof opts.startRow === "number" && typeof opts.endRow === "number" && opts.endRow >= opts.startRow && opts.startRow >= 1) {
    const offset = opts.startRow - 1;
    const limit = opts.endRow - opts.startRow + 1;
    baseSql = `SELECT * FROM (${baseSql}) AS scoped_slice LIMIT ${limit} OFFSET ${offset}`;
  }
  return exportTrustedQuery(baseSql, opts.format, opts.signal, opts.progress);
}
