import type { Dataset } from "@/lib/storage/catalog";
import type { Result } from "@/lib/analytics/analytics";
import { buildChartOption } from "@/lib/charts/chart-option";
import { paperChart } from "@/lib/charts/chart-theme";
import { getReportPages, resolveReportTokens, type Report } from "@/lib/exports/report-model";

export interface PdfExportOptions {
  quality?: "standard" | "high";
  pageRange?: string;
}

function hexToRgb(hex?: string): [number, number, number] {
  const clean = (hex ?? "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return [40, 100, 203];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function parseSelectedPages(rangeSpec: string | undefined, total: number): Set<number> | null {
  if (!rangeSpec || !rangeSpec.trim() || rangeSpec.trim().toLowerCase() === "all") return null;
  const set = new Set<number>();
  for (const part of rangeSpec.split(",")) {
    const trimmed = part.trim();
    const dash = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
    if (dash) {
      const start = Math.max(1, Number(dash[1]));
      const end = Math.min(total, Number(dash[2]));
      for (let i = start; i <= end; i++) set.add(i);
    } else if (/^\d+$/.test(trimmed)) {
      const p = Number(trimmed);
      if (p >= 1 && p <= total) set.add(p);
    }
  }
  return set.size ? set : null;
}

async function renderChartPng(result: Result, kind: string, dpr: number, color?: string, labels?: boolean): Promise<string> {
  const ec = await import("@/lib/charts/runtime");
  if (kind === "map") await import("@/lib/charts/geography");
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:720px;height:340px;pointer-events:none;background:#fff;";
  document.body.appendChild(host);
  const chart = ec.init(host, undefined, { renderer: "canvas", devicePixelRatio: dpr });
  try {
    chart.setOption(buildChartOption(result, kind, paperChart, color, labels, false, false, false), true);
    return chart.getDataURL({ type: "png", pixelRatio: dpr, backgroundColor: "#ffffff" });
  } finally {
    chart.dispose();
    host.remove();
  }
}

export async function exportReportPdf(data: Dataset, report: Report, opts: PdfExportOptions = {}): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const orientation = report.orientation ?? "portrait";
  const pageSize = report.pageSize ?? "a4";
  const format: "a4" | "letter" | [number, number] =
    pageSize === "custom"
      ? [report.customWidthMm ?? 210, report.customHeightMm ?? 297]
      : pageSize;

  // Core PDF fonts use WinAnsi. Keep currency and sign searchable.
  const printable = (value:string) => value.replaceAll("₹","INR ").replaceAll("−","-").replaceAll("↔"," / ").replaceAll("→"," -> ");
  const doc = new jsPDF({ unit: "mm", format, orientation });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const m = report.margins ?? { top: 15, right: 15, bottom: 18, left: 15 };
  const width = Math.max(60, pageW - m.left - m.right);
  const bottom = pageH - m.bottom;
  const dpr = opts.quality === "high" ? 3 : 2;
  const accentRgb = hexToRgb(report.theme?.palette?.[0]);
  const fontFamily = report.theme?.font === "serif" ? "times" : report.theme?.font === "monospace" ? "courier" : "helvetica";

  let y = m.top + 3;

  const ensureSpace = (needed: number) => {
    if (y > m.top + 3 && y + needed > bottom) {
      doc.addPage();
      y = m.top + 3;
    }
  };

  doc.setFillColor(...accentRgb);
  doc.rect(m.left, y - 5, width, 1.4, "F");
  doc.setFont(fontFamily, "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...accentRgb);
  doc.text(printable(report.headerText?.trim() || report.theme?.brandTitle?.trim() || "ANALYST · LOCAL REPORT"), m.left, y);
  doc.setFont(fontFamily, "normal");
  doc.setTextColor(93, 86, 78);
  doc.text(new Date().toLocaleDateString(), pageW - m.right, y, { align: "right" });
  y += 7;

  doc.setFont(fontFamily, "bold");
  doc.setFontSize(18);
  doc.setTextColor(28, 25, 23);
  const resolvedTitle = resolveReportTokens(report.title.trim() || `${data.name} report`, data);
  const titleLines = doc.splitTextToSize(printable(resolvedTitle), width) as string[];
  doc.text(titleLines, m.left, y);
  y += titleLines.length * 7;

  if (report.description.trim()) {
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(10);
    doc.setTextColor(93, 86, 78);
    const descLines = doc.splitTextToSize(printable(resolveReportTokens(report.description.trim(), data)), width) as string[];
    doc.text(descLines, m.left, y);
    y += descLines.length * 4.8 + 2;
  }

  doc.setDrawColor(226, 223, 218);
  doc.line(m.left, y, m.left + width, y);
  y += 7;

  const pages = getReportPages(report);
  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    const rPage = pages[pageIdx];
    if (pageIdx > 0 && y > m.top + 3) {
      doc.addPage();
      y = m.top + 3;
    }
    if (pages.length > 1 && rPage.name.toLowerCase() !== rPage.sections[0]?.title.toLowerCase()) {
      doc.setFont(fontFamily, "bold");
      doc.setFontSize(10);
      doc.setTextColor(...accentRgb);
      doc.text(printable(rPage.name), m.left, y);
      y += 6;
    }

    for (const section of rPage.sections) {

      if (section.kind === "page_break") {
        doc.addPage();
        y = m.top + 3;
        continue;
      }
      if (section.kind === "divider") {
        ensureSpace(8);
        doc.setDrawColor(200, 206, 220);
        doc.line(m.left, y, m.left + width, y);
        y += 6;
        continue;
      }

      // Measure wrapped captions before placing the heading. Keep charts with their evidence.
      const isTable = ["table", "audit", "pivot"].includes(section.kind);
      const isChart = section.result?.rows.length && !isTable && section.kind !== "kpi";
      // Leave room for the evidence and disclosures on a mixed closing page.
      const chartHeight = rPage.sections.some(item => item.kind === "table") ? 73 : 85;
      const titleSize = section.kind === "cover" ? 16 : 12.5;
      doc.setFont(fontFamily, "bold");
      doc.setFontSize(titleSize);
      const heading: string[] = section.title.trim()
        ? doc.splitTextToSize(printable(resolveReportTokens(section.title, data)), width) : [];
      const headingHeight = heading.length * (section.kind === "cover" ? 6.5 : 5.5) + 1;
      doc.setFont(fontFamily, "normal");
      doc.setFontSize(9.5);
      const lines: string[] = section.text.trim()
        ? doc.splitTextToSize(printable(resolveReportTokens(section.text.trim(), data)), width) : [];
      const captionHeight = lines.length * 4.5 + 2;
      // Keep small tables together, and reserve the header and first row for longer ones.
      const cols = isTable ? section.result?.columns.slice(0, 6) ?? [] : [];
      const colW = width / Math.max(1, cols.length);
      doc.setFontSize(8);
      doc.setFont(fontFamily, "bold");
      const headers = cols.map(c => doc.splitTextToSize(printable(c), colW - 3) as string[]);
      const headerHeight = 3 + 3.5 * Math.max(1, ...headers.map(lines => lines.length));
      const rows = isTable ? section.result?.rows.slice(0, 100) ?? [] : [];
      const measured = rows.map(row => {
        const cells = cols.map((_, idx) => {
          doc.setFont(fontFamily, section.title === "Key business figures" && idx === 1 ? "bold" : "normal");
          return doc.splitTextToSize(printable(String(row[idx] || "—")), colW - 3) as string[];
        });
        return { cells, height: 2.6 + 3.5 * Math.max(1, ...cells.map(lines => lines.length)) };
      });
      const tableHeight = headerHeight + measured.reduce((sum, row) => sum + row.height, 0);
      const tableStart = tableHeight < (bottom - m.top) * .45 ? tableHeight : headerHeight + (measured[0]?.height ?? 0);
      const required = headingHeight + (isChart ? captionHeight + chartHeight + 3 : isTable ? captionHeight + tableStart : Math.min(captionHeight, 32));
      ensureSpace(Math.min(required, bottom - m.top - 3));
      if (heading.length) {
        doc.setFont(fontFamily, "bold");
        doc.setFontSize(titleSize);
        doc.setTextColor(28, 25, 23);
        doc.text(heading, m.left, y);
        y += headingHeight;
      }

      if (section.kind === "toc") {
        const allTitles = pages.flatMap(pg => pg.sections.filter(s => s.kind !== "toc" && s.kind !== "divider" && s.kind !== "page_break" && s.title).map(s => `• ${s.title}`));
        doc.setFont(fontFamily, "normal");
        doc.setFontSize(9.5);
        doc.setTextColor(61, 56, 51);
        for (const item of allTitles) {
          const wrapped = doc.splitTextToSize(printable(item), width - 4) as string[];
          for (const line of wrapped) {
            ensureSpace(5);
            doc.text(line, m.left + 2, y);
            y += 4.8;
          }
        }
        y += 3;
        continue;
      }

      if (section.text.trim()) {
        doc.setFont(fontFamily, "normal");
        doc.setFontSize(9.5);
        doc.setTextColor(61, 56, 51);
        for (const line of lines) {
          ensureSpace(5);
          doc.text(line, m.left, y);
          y += 4.5;
        }
        y += 2;
      }

      if (section.imageDataUrl) {
        const MAX_IMAGE_DATA_URL_LEN = Math.ceil((5 * 1024 * 1024 * 4) / 3) + 64;
        const imgMatch = section.imageDataUrl.length <= MAX_IMAGE_DATA_URL_LEN
          ? /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.exec(section.imageDataUrl)
          : null;
        if (imgMatch) {
          try {
            const props = doc.getImageProperties(section.imageDataUrl);
            if (props.width > 0 && props.height > 0) {
              const imgW = Math.min(width, 120);
              const imgH = Math.min(bottom - m.top - 8, Math.max(12, imgW * (props.height / props.width)));
              ensureSpace(imgH + 4);
              doc.addImage(section.imageDataUrl, imgMatch[1] === "jpeg" ? "JPEG" : "PNG", m.left, y, imgW, imgH);
              y += imgH + 4;
            }
          } catch {
            // Skip invalid/corrupt embedded image data URLs safely.
          }
        }
      }

      if (section.result && section.kind === "kpi") {
        doc.setFont(fontFamily, "normal");
        doc.setFontSize(8.5);
        const labelLines = doc.splitTextToSize(printable(section.result.columns[0] ?? "Value"), width - 10) as string[];
        doc.setFont(fontFamily, "bold");
        doc.setFontSize(15);
        const valueLines = doc.splitTextToSize(printable(String(section.result.rows[0]?.[0] ?? "—")), width - 10) as string[];
        const boxH = Math.max(18, 6 + labelLines.length * 4 + valueLines.length * 6.5);
        ensureSpace(boxH + 5);
        doc.setFillColor(246, 247, 250);
        doc.setDrawColor(221, 225, 235);
        doc.roundedRect(m.left, y, width, boxH, 2, 2, "FD");
        doc.setFont(fontFamily, "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(93, 86, 78);
        doc.text(labelLines, m.left + 5, y + 6);
        doc.setFont(fontFamily, "bold");
        doc.setFontSize(15);
        doc.setTextColor(...accentRgb);
        doc.text(valueLines, m.left + 5, y + 7 + labelLines.length * 4 + 3);
        y += boxH + 5;
      } else if (section.result && isTable) {
        const drawHeader = () => {
          ensureSpace(headerHeight);
          doc.setFillColor(242, 239, 233);
          doc.rect(m.left, y, width, headerHeight, "F");
          doc.setFont(fontFamily, "bold");
          doc.setFontSize(8);
          doc.setTextColor(28, 25, 23);
          headers.forEach((c, idx) => doc.text(c, m.left + idx * colW + 1.5, y + 4.4, { maxWidth: colW - 3 }));
          y += headerHeight;
        };
        drawHeader();
        doc.setFont(fontFamily, "normal");
        doc.setFontSize(8);
        for (const [index, { cells, height }] of measured.entries()) {
          // Move normal rows intact. A single wrapped cell may itself span
          // more than a page, so split it only at measured line boundaries.
          const lines = Math.max(1, ...cells.map(cell => cell.length));
          const fitsPage = height <= bottom - m.top - 3 - headerHeight;
          let start = 0;
          while (start < lines) {
            if (y + (fitsPage ? height : 6.1) > bottom) {
              doc.addPage();
              y = m.top + 3;
              drawHeader();
            }
            const count = Math.max(1, Math.min(lines - start, Math.floor((bottom - y - 2.6) / 3.5)));
            const block = 2.6 + 3.5 * count;
            if (index % 2 === 1) {
              doc.setFillColor(250, 249, 246);
              doc.rect(m.left, y, width, block, "F");
            }
            doc.setTextColor(60, 56, 52);
            cells.forEach((cell, idx) => {
              const figure = section.title === "Key business figures" && idx === 1;
              const chunk = cell.slice(start, start + count);
              if (!chunk.length) return;
              doc.setFont(fontFamily, figure ? "bold" : "normal");
              doc.text(chunk, m.left + (figure ? (idx + 1) * colW - 1.5 : idx * colW + 1.5),
                y + 4.1, { align: figure ? "right" : "left", lineHeightFactor: 1.2 });
            });
            doc.setFont(fontFamily, "normal");
            doc.setDrawColor(232, 228, 220);
            y += block;
            doc.line(m.left, y, m.left + width, y);
            start += count;
          }
        }
        if (section.result.rows.length > rows.length || section.result.columns.length > cols.length) {
          ensureSpace(6);
          doc.setFontSize(7.5);
          doc.setTextColor(93, 86, 78);
          doc.text(
            `Showing ${rows.length} of ${section.result.rows.length} rows (${cols.length} of ${section.result.columns.length} columns). Export XLSX/CSV for complete rows.`,
            m.left,
            y + 3.5,
          );
          y += 6;
        }
        y += 3;
      } else if (section.result && section.result.rows.length) {
        ensureSpace(chartHeight + 3);
        const png = await renderChartPng(section.result, section.kind, dpr, section.color, section.labels);
        const chartWidth = Math.min(width, chartHeight * 720 / 340);
        doc.addImage(png, "PNG", m.left + (width - chartWidth) / 2, y, chartWidth, chartHeight, undefined, "FAST");
        y += chartHeight + 3;
      }

      if (section.pageBreakAfter && section !== rPage.sections.at(-1)) {
        doc.addPage();
        y = m.top + 3;
      } else {
        y += report.spacingMm ?? 2;
      }
    }
  }

  if (report.assumptions?.trim() || report.freshnessNote?.trim()) {
    ensureSpace(14);
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(8);
    doc.setTextColor(92, 86, 80);
    const note = printable([report.freshnessNote?.trim(), report.assumptions?.trim()].filter(Boolean).join(" — "));
    const lines = (doc.splitTextToSize(note, width) as string[]).slice(0, 4);
    doc.text(lines, m.left, y);
  }

  const total = doc.getNumberOfPages();
  const keepPages = parseSelectedPages(opts.pageRange, total);
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(8);
    doc.setTextColor(99, 93, 85);
    doc.setDrawColor(226, 223, 218);
    doc.line(m.left, pageH - 13, pageW - m.right, pageH - 13);
    if (p > 1) {
      doc.setFont(fontFamily, "bold");
      doc.text(printable(report.headerText?.trim() || "ANALYST"), m.left, 9);
      doc.setFont(fontFamily, "normal");
      doc.line(m.left, 12, pageW - m.right, 12);
    }
    doc.text(printable(report.footerText?.trim() || "Analyst · Processed 100% locally in your browser"), m.left, pageH - 8);
    if (report.showPageNumbers !== false) {
      doc.text(`Page ${p} of ${total}`, pageW - m.right, pageH - 8, { align: "right" });
    }
  }

  if (keepPages && keepPages.size < total) {
    for (let p = total; p >= 1; p--) {
      if (!keepPages.has(p)) doc.deletePage(p);
    }
  }

  return doc.output("blob");
}
