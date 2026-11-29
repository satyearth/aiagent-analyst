import type { Dataset } from "./catalog";
import type { Result } from "./analytics";
import { buildChartOption } from "./chart-option";
import type { Report } from "./reports";

async function renderChartPng(result: Result, kind: string, color?: string, labels?: boolean): Promise<string> {
  const ec = await import("echarts");
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:720px;height:340px;pointer-events:none;background:#fff;";
  document.body.appendChild(host);
  const chart = ec.init(host, undefined, { renderer: "canvas", devicePixelRatio: 2 });
  try {
    chart.setOption(buildChartOption(result, kind, "#172038", color, labels), true);
    return chart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#ffffff" });
  } finally {
    chart.dispose();
    host.remove();
  }
}

export async function exportReportPdf(data: Dataset, report: Report): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const margin = 15;
  const width = 210 - margin * 2;
  const bottom = 278;
  let y = 18;

  const ensureSpace = (needed: number) => {
    if (y + needed > bottom) {
      doc.addPage();
      y = 18;
    }
  };

  doc.setFillColor(80, 72, 198);
  doc.rect(margin, y - 5, width, 1.4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(80, 72, 198);
  doc.text("CLEANLYTICS · LOCAL REPORT", margin, y);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(89, 100, 121);
  doc.text(`${data.name} · ${new Date().toLocaleDateString()}`, 210 - margin, y, { align: "right" });
  y += 7;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(23, 32, 56);
  const titleLines = doc.splitTextToSize(report.title.trim() || `${data.name} report`, width) as string[];
  doc.text(titleLines, margin, y);
  y += titleLines.length * 7;

  if (report.description.trim()) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(89, 100, 121);
    const descLines = doc.splitTextToSize(report.description.trim(), width) as string[];
    doc.text(descLines, margin, y);
    y += descLines.length * 4.8 + 2;
  }

  doc.setDrawColor(221, 225, 235);
  doc.line(margin, y, margin + width, y);
  y += 7;

  for (const section of report.sections) {
    ensureSpace(18);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.setTextColor(23, 32, 56);
    const heading = doc.splitTextToSize(section.title || "Section", width) as string[];
    doc.text(heading, margin, y);
    y += heading.length * 5.5 + 1;

    if (section.text.trim()) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(56, 67, 89);
      const lines = doc.splitTextToSize(section.text.trim(), width) as string[];
      for (const line of lines) {
        ensureSpace(5);
        doc.text(line, margin, y);
        y += 4.5;
      }
      y += 2;
    }

    if (section.result && section.kind === "kpi") {
      ensureSpace(22);
      doc.setFillColor(246, 247, 250);
      doc.setDrawColor(221, 225, 235);
      doc.roundedRect(margin, y, width, 18, 2, 2, "FD");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(89, 100, 121);
      doc.text(section.result.columns[0] ?? "Value", margin + 5, y + 6);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(15);
      doc.setTextColor(80, 72, 198);
      doc.text(String(section.result.rows[0]?.[0] ?? "—"), margin + 5, y + 14);
      y += 23;
    } else if (section.result && section.kind === "table") {
      const cols = section.result.columns.slice(0, 8);
      const colW = width / Math.max(1, cols.length);
      const rows = section.result.rows.slice(0, 60);
      const drawHeader = () => {
        ensureSpace(12);
        doc.setFillColor(238, 237, 255);
        doc.rect(margin, y, width, 6.5, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(23, 32, 56);
        cols.forEach((c, idx) => doc.text(c.slice(0, 22), margin + idx * colW + 1.5, y + 4.4, { maxWidth: colW - 3 }));
        y += 6.5;
      };
      drawHeader();
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      for (const row of rows) {
        if (y + 6 > bottom) {
          doc.addPage();
          y = 18;
          drawHeader();
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8);
        }
        doc.setTextColor(56, 67, 89);
        cols.forEach((_, idx) => {
          const val = String(row[idx] ?? "NULL").slice(0, 26);
          doc.text(val, margin + idx * colW + 1.5, y + 4.2, { maxWidth: colW - 3 });
        });
        doc.setDrawColor(235, 238, 245);
        doc.line(margin, y + 5.8, margin + width, y + 5.8);
        y += 6;
      }
      if (section.result.rows.length > rows.length || section.result.columns.length > cols.length) {
        ensureSpace(6);
        doc.setFontSize(7.5);
        doc.setTextColor(89, 100, 121);
        doc.text(`Showing ${rows.length} of ${section.result.rows.length} rows (${cols.length} of ${section.result.columns.length} columns).`, margin, y + 3.5);
        y += 6;
      }
      y += 3;
    } else if (section.result && section.result.rows.length) {
      ensureSpace(88);
      const png = await renderChartPng(section.result, section.kind, section.color, section.labels);
      doc.addImage(png, "PNG", margin, y, width, 85);
      y += 90;
    }
    y += 3;
  }

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(120, 130, 150);
    doc.text("Cleanlytics · Processed 100% locally in your browser", margin, 289);
    doc.text(`Page ${p} of ${total}`, 210 - margin, 289, { align: "right" });
  }

  return doc.output("blob");
}
