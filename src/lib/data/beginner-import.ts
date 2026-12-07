import { discard, inspect, page, workbook } from "./engine";
import { extractZipDatasetFiles, validateFileHeader, type WorkbookSheet } from "./import-parsers";
import type { Dataset } from "./catalog";
import type { Result } from "./analytics";

export const beginnerAccept = ".csv,.tsv,.txt,.xlsx,.ods,.json,.jsonl,.ndjson,.parquet,.xml,.pdf,.zip";

export interface UploadTable {
  key: string;
  file: File;
  sheet?: WorkbookSheet;
  title: string;
  data?: Dataset;
  preview?: Result;
  headerRow?: number;
  sheetIndex?: number;
  headerNote?: string;
  error?: string;
  blanks?: number;
  duplicateHeaders?: number;
  blankColumns?: number;
}

function filled(cell: unknown) {
  return cell != null && String(cell).trim() !== "";
}

function fieldName(cell: unknown) {
  return typeof cell === "string" && /[\p{L}]/u.test(cell) && /^[\p{L}][\p{L}\p{N} _%#()./-]{0,63}$/u.test(cell)
    && !/^(true|false|null|n\/a)$/i.test(cell);
}

export function workbookLayout(rows: WorkbookSheet["data"]) {
  const samples = rows.slice(0, 36).map((row, index) => ({ row, index, values: row.filter(filled) })).filter(item => item.values.length);
  if (!samples.length && !rows.some(row => row.some(filled))) return { empty: true, row: 0, note: "Empty worksheet" };
  const first = samples[0];
  const candidate = samples.slice(0, 12).find((item, index) => {
    if (item.index > 19 || item.values.length < 2 || !item.values.every(fieldName)) return false;
    if (samples.slice(0, index).some(prior => prior.values.length >= item.values.length)) return false;
    const followers = samples.slice(index + 1, index + 5);
    const knownLabels = item.values.filter(cell => /\b(id|code|name|date|time|category|status|region|product|customer|price|amount|quantity|revenue|cost|email|city|country)\b/i.test(String(cell).replaceAll("_", " ")));
    return followers.length >= 1 && followers.every(follower => follower.values.length <= item.values.length)
      && (knownLabels.length >= 2 || followers.some(follower => follower.values.length >= 2 && follower.values.some(cell => !fieldName(cell))));
  });
  if (candidate) return { empty: false, row: candidate.index + 1, note: "Header detected from labels above data rows." };
  return {
    empty: false,
    row: 0,
    note: first?.values.every(fieldName)
      ? "Header is uncertain. Keeping every row until you confirm a header."
      : "No reliable header found. Keeping every row.",
  };
}

export async function inspectUploadTable(item: UploadTable, row?: number): Promise<UploadTable> {
  let data: Dataset | undefined;
  try {
    data = await inspect(item.file, item.sheet, row === undefined ? undefined : { headerRow: row });
    if (item.sheet) {
      data = { ...data, name: item.title, workbookHeaderRow: row, workbookSheetIndex: item.sheetIndex };
    }
    const sample = await page(data, { search: "", filters: [], sorting: [], offset: 0, limit: 5 });
    const columns = data.columns.map(column => column.name);
    return { ...item, headerRow: row, error: undefined, data, preview: { columns, rows: sample.rows } };
  } catch (error) {
    if (data) await discard(data.id).catch(() => {});
    return { ...item, headerRow: row, data: undefined, preview: undefined, error: error instanceof Error ? error.message : String(error) };
  }
}

async function inspectFile(file: File): Promise<UploadTable[]> {
  const ext = file.name.split(".").at(-1)?.toLowerCase() ?? "";
  const base = { key: crypto.randomUUID(), file, title: file.name };
  try {
    if (ext === "zip") {
      const entries = await extractZipDatasetFiles(file);
      return (await Promise.all(entries.map(inspectFile))).flat();
    }
    if (!["xlsx", "ods", "xml", "pdf"].includes(ext)) return [await inspectUploadTable(base)];
    await validateFileHeader(file, ext);
    const sheets = await workbook(file, ext);
    if (!sheets.length) throw new Error("No readable tables were found.");
    const tables: UploadTable[] = [];
    for (const [sheetIndex, sheet] of sheets.entries()) {
      const layout = workbookLayout(sheet.data);
      const title = file.name + " · " + sheet.sheet;
      const labels = layout.row > 0 ? sheet.data[layout.row - 1].filter(filled).map(cell => String(cell).trim().toLowerCase()) : [];
      const occupied = new Set<number>();
      let width = 0;
      const dataRows = sheet.data.slice(layout.row);
      for (const row of dataRows) {
        width = Math.max(width, row.length);
        row.forEach((cell, index) => { if (filled(cell)) occupied.add(index); });
      }
      const item = {
        ...base, key: crypto.randomUUID(), title, sheet, sheetIndex, headerNote: layout.note,
        blanks: dataRows.filter(row => !row.some(filled)).length,
        duplicateHeaders: labels.length - new Set(labels).size,
        blankColumns: width - occupied.size,
      };
      tables.push(layout.empty ? { ...item, error: "Empty worksheet" } : await inspectUploadTable(item, layout.row));
    }
    return tables;
  } catch (error) {
    return [{ ...base, error: error instanceof Error ? error.message : String(error) }];
  }
}

export async function inspectUploads(files: File[]) {
  const tables: UploadTable[] = [];
  for (const file of files) tables.push(...await inspectFile(file));
  return tables;
}
