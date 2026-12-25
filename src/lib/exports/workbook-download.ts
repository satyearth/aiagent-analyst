import { page } from "@/lib/database/engine";
import { activeProjectTables } from "@/lib/analytics/workbook-analytics";
import { download } from "@/lib/exports/download";
import { exportRows } from "@/lib/exports/export";
import { shortDatasetLabel } from "@/components/ui/workbook-tabs";
import { original as readOriginalBlob, type Dataset } from "@/lib/storage/catalog";

function workbookBaseName(data: Dataset): string {
  return (data.workbookName ?? shortDatasetLabel(data)).replace(/\.[^.]+$/, "");
}

export function canExportWorkbook(data: Dataset, activeSheets: Dataset[]): boolean {
  const totalCells = activeSheets.reduce((sum, d) => sum + d.rowCount * d.columns.length, 0);

  return (
    activeSheets.length > 1
    && Boolean(data.workbookName)
    && totalCells <= 200_000
    && !activeSheets.some(d => d.rowCount > 1_048_575 || d.columns.length > 16_384)
  );
}

/**
 * Exports all active worksheets in the current workbook to a multi-sheet `.xlsx`
 * file when within safe browser cell limits, falling back to single-sheet DuckDB
 * streaming export for very large sheets.
 */
export async function downloadCleanedWorkbook(
  data: Dataset,
  datasets: Dataset[],
  opts: {
    activeOnly?: boolean;
    preferCleanedName?: boolean;
    signal?: AbortSignal;
    onProgress?: (msg: string) => void;
  } = {},
): Promise<string> {
  const baseName = workbookBaseName(data);
  const activeSheets = activeProjectTables(data, datasets);
  if (canExportWorkbook(data, activeSheets)) {
    const { multiSheetWorkbookExport } = await import("@/lib/exports/xlsx");
    const sheets = [];
    for (const [idx, ds] of activeSheets.entries()) {
      opts.signal?.throwIfAborted();
      opts.onProgress?.(`Preparing ${shortDatasetLabel(ds)} (${idx + 1} of ${activeSheets.length})…`);
      const res = await page(ds, { search: "", filters: [], sorting: [], offset: 0, limit: ds.rowCount });
      sheets.push({
        name: shortDatasetLabel(ds),
        columns: ds.columns.map(c => c.name),
        types: ds.columns.map(c => c.type),
        rows: res.rows,
        freezeHeader: true,
        autoFilter: true,
      });
    }
    const suffix = opts.preferCleanedName || activeSheets.some(s => s.parentId) ? "cleaned" : "unchanged";
    const filename = `${baseName}-${suffix}.xlsx`;
    download(multiSheetWorkbookExport(sheets, opts.signal), filename);
    return `${filename} (values & headers only)`;
  }

  const ac = new AbortController();
  const signal = opts.signal ?? ac.signal;
  if (activeSheets.length > 1) {
    opts.onProgress?.(`Workbook exceeds multi-sheet limit (200,000 cells); exporting "${shortDatasetLabel(data)}" only.`);
  }
  const blob = await exportRows(data, "xlsx", signal, opts.onProgress ?? (() => {}));
  const suffix = opts.preferCleanedName || data.parentId ? "cleaned" : "unchanged";
  const filename = `${baseName}-${suffix}.xlsx`;
  download(blob, filename);
  return activeSheets.length > 1
    ? `${filename} (single sheet exported — other sheets omitted because workbook exceeds 200,000 cells)`
    : filename;
}

export function resolveOriginalDataset(data: Dataset, datasets: Dataset[] = []): Dataset {
  const byId = new Map(datasets.map(d => [d.id, d]));
  let cur: Dataset = data;
  const seen = new Set<string>();
  while (cur.parentId && !seen.has(cur.id)) {
    seen.add(cur.id);
    const parent = byId.get(cur.parentId);
    if (!parent) break;
    cur = parent;
  }
  return cur;
}

/**
 * Downloads the exact unmodified original `.xlsx` bytes preserved at upload time.
 */
export async function downloadOriginalWorkbook(data: Dataset, datasets: Dataset[] = []): Promise<string> {
  const rawRoot = resolveOriginalDataset(data, datasets);
  const blob = await readOriginalBlob(rawRoot);
  const extension="."+(rawRoot.format||"xlsx");
  const label=shortDatasetLabel(rawRoot);
  const name=rawRoot.workbookName??(label.toLowerCase().endsWith(extension)?label:label+extension);
  download(blob, name);
  return name;
}
