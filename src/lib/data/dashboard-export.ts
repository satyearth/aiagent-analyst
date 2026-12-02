import type { Dataset } from "./catalog";
import type { Board } from "./board-types";
import { getBoardPages } from "./boards";
import { download } from "./download";
import type { WidgetExecutionOutput } from "./dashboard-engine";

export async function exportPortableDashboardJson(board: Board, data: Dataset, includeData: boolean) {
  let embeddedData: { name: string; columns: { name: string; type: string }[]; rows: (string | null)[][] } | undefined;
  if (includeData) {
    const { query } = await import("./analytics");
    const { table } = await import("./engine");
    const res = await query(data, `SELECT * FROM ${table(data.id)} LIMIT 5000`);
    embeddedData = { name: data.name, columns: data.columns, rows: res.rows };
  }
  const payload = {
    version: 1 as const,
    app: "cleanlytics-dashboard" as const,
    exportedAt: Date.now(),
    dataset: data.name,
    board,
    ...(embeddedData ? { embeddedData } : {}),
  };
  const stem = (board.name || "dashboard").replace(/[<>:"/\\|?*]+/g, "_");
  download(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), `${stem}.dashboard.json`);
}

async function svgElementToPngUrl(svg: SVGSVGElement, bg: string): Promise<string> {
  const xml = new XMLSerializer().serializeToString(svg);
  const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    const loaded = new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("SVG render failed."));
    });
    img.src = url;
    await loaded;
    const rect = svg.getBoundingClientRect();
    const w = Math.max(300, Math.round(rect.width || 560));
    const h = Math.max(180, Math.round(rect.height || 280));
    const canvas = document.createElement("canvas");
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(2, 2);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportDashboardPng(board: Board, canvasEl: HTMLElement | null) {
  const out = document.createElement("canvas");
  out.width = 1400;
  out.height = 960;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = board.theme?.background || "#f8f9fc";
  ctx.fillRect(0, 0, out.width, out.height);

  ctx.fillStyle = board.theme?.palette?.[0] || "#5048c6";
  ctx.fillRect(40, 32, out.width - 80, 4);
  ctx.fillStyle = board.theme?.text || "#172038";
  ctx.font = "bold 28px sans-serif";
  ctx.fillText(board.name || "Dashboard", 40, 74);
  ctx.font = "14px sans-serif";
  ctx.fillStyle = "#596479";
  ctx.fillText(`Cleanlytics Local Dashboard · ${new Date().toLocaleString()}`, 40, 98);

  const cards = canvasEl ? Array.from(canvasEl.querySelectorAll<HTMLElement>(".ws-widget")) : [];
  let cx = 40;
  let cy = 124;
  const cardW = 640;
  const cardH = 380;

  for (const card of cards.slice(0, 4)) {
    ctx.fillStyle = board.theme?.surface || "#ffffff";
    ctx.strokeStyle = "#dfe3ef";
    ctx.lineWidth = 2;
    ctx.fillRect(cx, cy, cardW, cardH);
    ctx.strokeRect(cx, cy, cardW, cardH);

    const title = card.querySelector(".ws-widget-title strong")?.textContent || "Widget";
    ctx.fillStyle = board.theme?.text || "#172038";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText(title.slice(0, 48), cx + 16, cy + 28);

    const svg = card.querySelector<SVGSVGElement>("svg");
    if (svg) {
      try {
        const imgUrl = await svgElementToPngUrl(svg, board.theme?.surface || "#ffffff");
        const img = new Image();
        await new Promise<void>(r => { img.onload = () => r(); img.onerror = () => r(); img.src = imgUrl; });
        ctx.drawImage(img, cx + 16, cy + 44, cardW - 32, cardH - 60);
      } catch { /* fallback label only */ }
    } else {
      const kpiText = card.querySelector(".ws-kpi")?.textContent || card.innerText.slice(title.length).trim().slice(0, 120);
      ctx.font = "bold 36px sans-serif";
      ctx.fillStyle = board.theme?.palette?.[0] || "#5048c6";
      ctx.fillText(kpiText || "—", cx + 24, cy + 190);
    }

    if (cx === 40) cx = 710;
    else { cx = 40; cy += 400; }
  }

  const blob = await new Promise<Blob>((resolve, reject) =>
    out.toBlob(b => b ? resolve(b) : reject(new Error("Could not encode PNG.")), "image/png"),
  );
  const stem = (board.name || "dashboard").replace(/[<>:"/\\|?*]+/g, "_");
  download(blob, `${stem}.png`);
}

export async function exportDashboardPdf(
  board: Board,
  data: Dataset,
  scope: "current" | "all",
  activePageId: string,
  outputs: Record<string, WidgetExecutionOutput>,
  canvasEl: HTMLElement | null,
) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const pages = getBoardPages(board);
  const targetPages = scope === "all" ? pages.filter(p => !p.hidden) : pages.filter(p => p.id === activePageId);
  const list = targetPages.length ? targetPages : pages.slice(0, 1);

  for (let idx = 0; idx < list.length; idx++) {
    const p = list[idx];
    if (idx > 0) doc.addPage();
    doc.setFillColor(80, 72, 198);
    doc.rect(14, 12, 269, 1.2, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(23, 32, 56);
    doc.text(`${board.name} — ${p.name}`, 14, 21);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(89, 100, 121);
    doc.text(`Dataset: ${data.name} (${data.rowCount.toLocaleString()} rows) · Page ${idx + 1}/${list.length} · Local Export`, 14, 27);

    let y = 35;
    for (const w of p.widgets.filter(item => !item.hidden)) {
      if (y > 175) {
        doc.addPage();
        y = 18;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(23, 32, 56);
      doc.text(w.title || w.mapping.kind, 14, y);
      y += 5;

      const out = outputs[w.id];
      const svg = p.id === activePageId
        ? canvasEl?.querySelector<SVGSVGElement>(`[data-widget-id="${w.id}"] svg`)
        : null;

      if (svg) {
        try {
          const png = await svgElementToPngUrl(svg, "#ffffff");
          doc.addImage(png, "PNG", 14, y, 130, 62);
          y += 66;
          continue;
        } catch { /* fall through to tabular summary */ }
      }

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(56, 67, 89);
      if (out?.comparison) {
        doc.text(`KPI: ${out.comparison.primary.toLocaleString()}${out.comparison.deltaPct !== undefined ? ` (${out.comparison.deltaPct >= 0 ? "+" : ""}${out.comparison.deltaPct.toFixed(1)}%)` : ""}`, 18, y);
        y += 6;
      } else if (out?.result.rows.length) {
        for (const r of out.result.rows.slice(0, 5)) {
          doc.text(r.map(v => v ?? "NULL").join(" | ").slice(0, 120), 18, y);
          y += 4.5;
        }
        y += 3;
      } else if (w.textContent) {
        const lines = doc.splitTextToSize(w.textContent, 250) as string[];
        doc.text(lines.slice(0, 5), 18, y);
        y += lines.slice(0, 5).length * 4.5 + 3;
      } else {
        doc.text(`Type: ${w.widgetType ?? w.mapping.kind} · Metric: ${w.mapping.measure}`, 18, y);
        y += 6;
      }
    }
  }

  const blob = doc.output("blob");
  const stem = (board.name || "dashboard").replace(/[<>:"/\\|?*]+/g, "_");
  download(blob, `${stem}.pdf`);
}
