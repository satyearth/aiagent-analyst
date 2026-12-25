import type { Result } from "@/lib/analytics/analytics";
import type { Dataset } from "@/lib/storage/catalog";
import { discard, inspectWithMeta, page, type ImportOptions } from "@/lib/database/engine";
import { decodeBytes, detectDelimitedMeta, splitDelimitedRecords, type WorkbookSheet } from "@/lib/parsing/import-parsers";
import {
  detectWorksheetStructure,
  type DetectedRegion,
  type DetectedRegionRole,
} from "@/lib/parsing/workbook-structure";
import { readWorkbook } from "./workbook-reader";
import type { SheetFormulaMeta } from "@/lib/parsing/xlsx-meta";

export const excelAccept = ".xlsx";
export const beginnerAccept = ".xlsx,.csv";

export interface UploadTable {
  key: string;
  title: string;
  file: File;
  sheet?: WorkbookSheet;
  sheetIndex: number;
  data?: Dataset;
  preview?: Result;
  headerRow?: number;
  autoHeaderRow?: number;
  headerNote?: string;
  error?: string;
  blanks: number;
  blankColumns: number;
  duplicateHeaders: number;
  workbookName?: string;
  tableName?: string;
  tableRole?: DetectedRegionRole;
  range?: string;
  colStart?: number;
  colEnd?: number;
  dataStartRow?: number;
  dataEndRow?: number;
  excludeRows?: number[];
  headerRows?: number[];
  headerOverride?: string[];
  summaryNote?: string;
  regionReason?: string;
  ambiguous?: boolean;
  ambiguityReason?: string;
  defaultSelected: boolean;
  formulas?: Record<string, string>;
  formulaCount?: number;
  missingCacheCount?: number;
  totalSheets?: number;
}

const cellText = (v: unknown) => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  return String(v).trim();
};

function regionImportOptions(item: UploadTable, headerOverrideRow?: number): ImportOptions | undefined {
  const effectiveHeader = headerOverrideRow !== undefined ? headerOverrideRow : item.headerRow;
  if (
    effectiveHeader === undefined
    && !item.colStart
    && !item.colEnd
    && !item.excludeRows?.length
    && !item.headerOverride?.length
  ) {
    return undefined;
  }

  const manualOverride = headerOverrideRow !== undefined && headerOverrideRow !== item.autoHeaderRow;
  const headerRow = effectiveHeader ?? 1;
  const startRow = manualOverride
    ? (headerRow === 0 ? 1 : headerRow + 1)
    : (item.dataStartRow ?? (headerRow === 0 ? 1 : headerRow + 1));
  const maxRows = item.dataEndRow && item.dataEndRow >= startRow
    ? item.dataEndRow - startRow + 1
    : undefined;

  return {
    headerRow,
    ...(item.colStart || item.colEnd || item.dataEndRow || item.excludeRows?.length ? {
      startRow,
      maxRows,
      colStart: item.colStart,
      colEnd: item.colEnd,
      excludeRows: item.excludeRows?.length ? item.excludeRows : undefined,
      headerOverride: !manualOverride && item.headerOverride?.length ? item.headerOverride : undefined,
    } : {}),
  };
}

export function workbookLayout(rows: WorkbookSheet["data"]) {
  const structure = detectWorksheetStructure("Sheet", rows);
  const primary = structure.regions.find(r => r.role === "primary") ?? structure.regions[0];
  if (!primary) return { row: 0, message: "No usable rows detected.", blanks: 0, blankColumns: 0, duplicateHeaders: 0 };

  let duplicateHeaders = 0;
  const seen = new Set<string>();
  for (const h of primary.headers) {
    const key = h.toLowerCase();
    if (seen.has(key)) duplicateHeaders++;
    seen.add(key);
  }
  const blankColumns = 0;
  const headerNote = primary.headerRows.length > 1
    ? `Combined multi-row header detected (rows ${primary.headerRows.join("–")}).`
    : primary.headerRow > 0
      ? "Header detected."
      : "No reliable header found. Keeping every row.";

  return {
    row: primary.headerRow,
    message: headerNote,
    blanks: primary.internalBlankRows,
    blankColumns,
    duplicateHeaders,
    structure,
    primary,
  };
}

export async function inspectUploadTable(item: UploadTable, manualHeader?: number): Promise<UploadTable> {
  const options = regionImportOptions(item, manualHeader);
  const effectiveHeader = manualHeader !== undefined ? manualHeader : item.headerRow;
  let inspected: Dataset | undefined;
  try {
    const res = await inspectWithMeta(item.file, item.sheet, options);
    inspected = res.dataset;
    const samplePage = await page(inspected, { search: "", filters: [], sorting: [], offset: 0, limit: 6 });
    const sample: Result = { columns: inspected.columns.map(c => c.name), rows: samplePage.rows };
    const shortTable = item.tableName ?? item.sheet?.sheet ?? item.file.name.replace(/\.[^.]+$/, "");
    const displayName = item.sheet
      ? (item.range && item.tableRole !== "primary" && !shortTable.startsWith(item.sheet.sheet)
        ? `${item.file.name} · ${item.sheet.sheet} (${shortTable})`
        : item.tableName && item.tableName !== item.sheet.sheet
          ? `${item.file.name} · ${item.tableName}`
          : `${item.file.name} · ${item.sheet.sheet}`)
      : item.file.name;

    const dataset: Dataset = {
      ...inspected,
      name: displayName,
      workbookName: item.workbookName ?? (item.sheet ? item.file.name : undefined),
      workbookHeaderRow: effectiveHeader,
      workbookSheetIndex: item.sheet ? item.sheetIndex : undefined,
      workbookRange: item.range,
      workbookTableName: shortTable,
      workbookTableRole: item.tableRole,
      workbookSummaryNote: item.summaryNote,
      workbookFormulas: item.formulas,
      workbookFormulaCount: item.formulaCount,
      workbookMissingCacheCount: item.missingCacheCount,
      workbookTotalSheets: item.totalSheets,
      workbookImportOptions: options ? {
        headerRow: options.headerRow,
        startRow: options.startRow,
        maxRows: options.maxRows,
        colStart: options.colStart,
        colEnd: options.colEnd,
        headerOverride: options.headerOverride,
        excludeRows: options.excludeRows,
      } : undefined,
    };

    const headerNote = item.headerNote && manualHeader === undefined
      ? item.headerNote
      : manualHeader !== undefined
        ? "Header set by you."
        : effectiveHeader === 0
          ? "Using automatic column names."
          : "Header detected.";

    return {
      ...item,
      data: dataset,
      preview: sample,
      headerRow: effectiveHeader,
      headerNote,
      error: undefined,
    };
  } catch (failure) {
    if (inspected) void discard(inspected.id).catch(() => {});
    return {
      ...item,
      data: undefined,
      preview: undefined,
      headerRow: effectiveHeader,
      error: failure instanceof Error ? failure.message : String(failure),
    };
  }
}

function mapRegionFormulas(
  meta: SheetFormulaMeta | undefined,
  region: DetectedRegion,
): { formulas?: Record<string, string>; formulaCount: number; missingCacheCount: number } {
  if (!meta || meta.formulaCount === 0) {
    return { formulaCount: 0, missingCacheCount: 0 };
  }
  const excluded = new Set(region.excludedRows);
  const excelRowToDataIdx = new Map<number, number>();
  let dataIdx = 0;
  for (let r = region.dataStartRow; r <= region.dataEndRow; r++) {
    if (excluded.has(r)) continue;
    excelRowToDataIdx.set(r, dataIdx++);
  }
  const mapped: Record<string, string> = {};
  let regionFormulaCount = 0;
  for (const [key, expr] of Object.entries(meta.formulas)) {
    const [rStr, cStr] = key.split(":");
    const r = Number(rStr);
    const c = Number(cStr);
    if (c < region.colStart || c > region.colEnd) continue;
    const mappedRow = excelRowToDataIdx.get(r);
    if (mappedRow !== undefined) {
      mapped[`${mappedRow}:${c - region.colStart}`] = expr;
      regionFormulaCount++;
    }
  }
  return {
    formulas: Object.keys(mapped).length ? mapped : undefined,
    formulaCount: regionFormulaCount,
    missingCacheCount: regionFormulaCount > 0 ? meta.missingCacheCount : 0,
  };
}

function buildRegionItem(
  file: File,
  key: string,
  sheet: WorkbookSheet | undefined,
  sheetIndex: number,
  region: DetectedRegion,
  totalUsable: number,
  ambiguous: boolean,
  ambiguityReason?: string,
  formulaMeta?: SheetFormulaMeta,
  totalSheets?: number,
): UploadTable {
  const shortTable = totalUsable > 1 && region.role !== "primary"
    ? `${sheet?.sheet ?? file.name} · ${region.role === "exercise" ? "Helper / exercise" : region.role === "note" ? "Notes" : region.range}`
    : (sheet?.sheet ?? file.name.replace(/\.[^.]+$/, ""));
  const title = sheet
    ? (totalUsable > 1 && region.role !== "primary" ? `${file.name} · ${shortTable}` : `${file.name} · ${sheet.sheet}`)
    : file.name;

  let duplicateHeaders = 0;
  const seen = new Set<string>();
  for (const h of region.headers) {
    const k = h.toLowerCase();
    if (seen.has(k)) duplicateHeaders++;
    seen.add(k);
  }

  return {
    key,
    title,
    file,
    sheet,
    sheetIndex,
    headerRow: region.headerRow,
    autoHeaderRow: region.headerRow,
    headerNote: region.headerRows.length > 1
      ? `Combined headers detected (rows ${region.headerRows.join("–")}).`
      : region.headerRow > 0
        ? "Header detected."
        : "No reliable header found. Keeping every row.",
    blanks: region.internalBlankRows,
    blankColumns: 0,
    duplicateHeaders,
    workbookName: sheet ? file.name : undefined,
    tableName: shortTable,
    tableRole: region.role,
    range: region.range,
    colStart: region.colStart,
    colEnd: region.colEnd,
    dataStartRow: region.dataStartRow,
    dataEndRow: region.dataEndRow,
    excludeRows: region.excludedRows,
    headerRows: region.headerRows,
    headerOverride: region.headerRows.length > 1 ? region.headers : undefined,
    summaryNote: region.summaryNote,
    regionReason: region.reason,
    ambiguous,
    ambiguityReason,
    defaultSelected: region.selected,
    ...mapRegionFormulas(formulaMeta, region),
    totalSheets,
  };
}

export async function inspectUploads(
  files: File[],
  options?: { signal?: AbortSignal; onInspect?:(id:string)=>void; onProgress?: (message: string) => void; excelOnly?: boolean },
): Promise<UploadTable[]> {
  if(files.reduce((total,file)=>total+file.size,0)>512*1024*1024) throw new Error("Upload at most 512 MiB per batch.");
  const tables: UploadTable[] = [];
  async function inspect(item:UploadTable) {
    const inspected=await inspectUploadTable(item);
    if(inspected.data) options?.onInspect?.(inspected.data.id);
    tables.push(inspected);
  }
  const signal = options?.signal;
  const report = options?.onProgress;
  const excelOnly = options?.excelOnly ?? false;

  for (const file of files) {
    signal?.throwIfAborted();
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";

    if (file.size === 0) {
      tables.push({
        key: `${file.name}:empty`,
        title: file.name,
        file,
        sheetIndex: 0,
        blanks: 0,
        blankColumns: 0,
        duplicateHeaders: 0,
        error: `"${file.name}" is empty (0 bytes).`,
        defaultSelected: false,
      });
      continue;
    }

    if (ext === "xls") {
      tables.push({
        key: `${file.name}:unsupported`,
        title: file.name,
        file,
        sheetIndex: 0,
        blanks: 0,
        blankColumns: 0,
        duplicateHeaders: 0,
        error: "Legacy .xls workbooks are not supported directly. Save as Microsoft Excel (.xlsx) and upload again.",
        defaultSelected: false,
      });
      continue;
    }

    if (excelOnly && ext !== "xlsx") {
      tables.push({
        key: `${file.name}:unsupported`,
        title: file.name,
        file,
        sheetIndex: 0,
        blanks: 0,
        blankColumns: 0,
        duplicateHeaders: 0,
        error: ext === "csv"
          ? "Attach CSV in Analyst chat. This view requires a Microsoft Excel (.xlsx) workbook."
          : `Unsupported file format (.${ext || "unknown"}). Please upload a Microsoft Excel (.xlsx) workbook.`,
        defaultSelected: false,
      });
      continue;
    }

    if (!["xlsx","csv","tsv","txt","json","jsonl","ndjson","parquet"].includes(ext)) {
      tables.push({
        key: `${file.name}:unsupported`,
        title: file.name,
        file,
        sheetIndex: 0,
        blanks: 0,
        blankColumns: 0,
        duplicateHeaders: 0,
        error: "Choose XLSX, CSV, TSV, delimited text, JSON, JSON Lines or Parquet.",
        defaultSelected: false,
      });
      continue;
    }

    if (ext === "xlsx") {
      report?.(`Reading "${file.name}"…`);
      let sheets: WorkbookSheet[];
      let formulaMap: Map<string, SheetFormulaMeta> = new Map();
      let fallbackWarning: string | undefined;
      try {
        const decoded = await readWorkbook(file, true, signal);
        sheets = decoded.sheets;
        formulaMap = decoded.formulas ?? formulaMap;
        fallbackWarning = (decoded as { warnings?: string[] }).warnings?.join(" ");
      } catch (err) {
        signal?.throwIfAborted();
        const msg = err instanceof Error ? err.message : "";
        const preserveMsg = /exceeds|compression|512 MiB|20,000|1,048,576|16,384|5,000,000|safety limit/i.test(msg);
        tables.push({
          key: `${file.name}:error`,
          title: file.name,
          file,
          sheetIndex: 0,
          blanks: 0,
          blankColumns: 0,
          duplicateHeaders: 0,
          error: preserveMsg ? msg : `Could not read "${file.name}". Check that it is a valid, unencrypted Excel (.xlsx) file.`,
          defaultSelected: false,
        });
        continue;
      }

      for (const [sheetIndex, sheet] of sheets.entries()) {
        signal?.throwIfAborted();
        report?.(`Inspecting "${sheet.sheet}" (${sheetIndex + 1} of ${sheets.length})…`);
        const structure = detectWorksheetStructure(sheet.sheet, sheet.data);
        const usableRegions = structure.regions.filter(r => r.rowCount > 0 || structure.regions.length === 1);

        if (!usableRegions.length || !sheet.data.some(row => row.some(cell => cellText(cell) !== ""))) {
          tables.push({
            key: `${sheetIndex}:empty`,
            title: `${file.name} · ${sheet.sheet}`,
            file,
            sheet,
            sheetIndex,
            blanks: 0,
            blankColumns: 0,
            duplicateHeaders: 0,
            workbookName: file.name,
            tableName: sheet.sheet,
            error: "Empty worksheet",
            defaultSelected: false,
          });
          continue;
        }

        // Order primary analytical regions first inside each worksheet
        const ordered = [...usableRegions].sort((a, b) => {
          const rank = (role: DetectedRegionRole) =>
            role === "primary" ? 0 : role === "secondary" ? 1 : role === "reference" ? 2 : role === "summary" ? 3 : role === "exercise" ? 4 : 5;
          return rank(a.role) - rank(b.role);
        });

        for (const [idx, region] of ordered.entries()) {
          signal?.throwIfAborted();
          const baseItem = buildRegionItem(
            file,
            `${sheetIndex}:${idx}:${region.range}`,
            sheet,
            sheetIndex,
            region,
            ordered.length,
            structure.ambiguous,
            structure.ambiguityReason,
            formulaMap.get(sheet.sheet),
            sheets.length,
          );
          if (fallbackWarning) {
            baseItem.summaryNote = baseItem.summaryNote ? `${baseItem.summaryNote} ${fallbackWarning}` : fallbackWarning;
          }
          await inspect(baseItem);
        }
      }
    } else {
      report?.(`Reading "${file.name}"…`);
      const baseItem: UploadTable = {
        key: `${file.name}:0`,
        title: file.name,
        file,
        sheetIndex: 0,
        blanks: 0,
        blankColumns: 0,
        duplicateHeaders: 0,
        tableName: file.name.replace(/\.[^.]+$/, ""),
        tableRole: "primary",
        defaultSelected: true,
      };
      if (["json","jsonl","ndjson","parquet"].includes(ext)) {
        await inspect(baseItem);
        continue;
      }
      try {
        const headLimit = 2 * 1024 * 1024;
        const { text } = decodeBytes(new Uint8Array(await file.slice(0, headLimit).arrayBuffer()));
        signal?.throwIfAborted();
        const delim = ext === "tsv" ? "\t" : detectDelimitedMeta(text).delimiter;
        const rows = splitDelimitedRecords(text, delim, 250);
        const truncated = file.size > headLimit || rows.length >= 250;
        const structure = detectWorksheetStructure(file.name, rows);
        const primary = structure.regions.find(r => r.role === "primary") ?? structure.regions[0];
        if (primary && primary.headerRow === 0) {
          baseItem.headerRow = 0;
          baseItem.autoHeaderRow = 0;
          baseItem.headerNote = "No reliable header found. Keeping every row.";
        } else if (primary && primary.headerRow > 1) {
          baseItem.headerRow = primary.headerRow;
          baseItem.autoHeaderRow = primary.headerRow;
          baseItem.dataStartRow = primary.dataStartRow;
          if (!truncated) {
            baseItem.colStart = primary.colStart;
            baseItem.colEnd = primary.colEnd;
            baseItem.excludeRows = primary.excludedRows;
          }
        }
      } catch (failure) {
        if (failure instanceof Error && failure.name === "AbortError") throw failure;
        // Fallback to direct delimited inspection
      }
      signal?.throwIfAborted();
      await inspect(baseItem);
    }
  }

  return tables;
}
