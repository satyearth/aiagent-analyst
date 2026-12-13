export type WorkbookCell = string | number | boolean | Date | null | undefined;

export type DetectedRegionRole = "primary" | "secondary" | "reference" | "exercise" | "summary" | "note";

export interface DetectedRegion {
  id: string;
  name: string;
  role: DetectedRegionRole;
  /** 1-based inclusive row/column bounds in the original worksheet */
  rowStart: number;
  rowEnd: number;
  colStart: number;
  colEnd: number;
  /** 1-based Excel A1 range (e.g. "A3:E28") */
  range: string;
  /** 1-based header row index inside the worksheet (0 when no reliable header exists) */
  headerRow: number;
  /** All 1-based header row indices when a multi-row or merged header is combined */
  headerRows: number[];
  /** 1-based row index where data records begin */
  dataStartRow: number;
  /** 1-based inclusive row index where data records end (after excluding summary footer rows) */
  dataEndRow: number;
  /** 1-based row indices excluded inside the range (e.g. blank separator rows or trailing totals) */
  excludedRows: number[];
  /** Resolved column headers matching colStart..colEnd */
  headers: string[];
  /** Actual record count (excluding headers, blank separator rows, and trailing summary rows) */
  rowCount: number;
  columnCount: number;
  /** Confidence score 0..1 */
  confidence: number;
  /** Default import selection state */
  selected: boolean;
  /** Plain-language explanation of why this region was detected or skipped */
  reason: string;
  /** Non-empty title or summary disclosure preserved from surrounding/footer rows */
  title?: string;
  summaryNote?: string;
  headerAmbiguous?: boolean;
  footerRowsCount: number;
  internalBlankRows: number;
  formulaLikeCount: number;
}

export interface WorksheetStructure {
  sheetName: string;
  totalRows: number;
  totalColumns: number;
  title?: string;
  regions: DetectedRegion[];
  analyticalCount: number;
  ambiguous: boolean;
  ambiguityReason?: string;
}

const GENERIC_SUBHEADERS = new Set([
  "amount", "value", "total", "count", "qty", "quantity", "rate", "ratio", "pct", "percent",
  "usd", "eur", "gbp", "inr", "date", "time", "id", "code", "name", "number", "score",
  "actual", "target", "budget", "forecast", "variance", "min", "max", "avg", "mean",
  "q1", "q2", "q3", "q4", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
]);

const SUMMARY_LABEL = /^(?:grand\s+)?totals?\b|^sub-?totals?\b|^overall\b|^sum\s*(?:of|:)?$|^averages?$|^avg\.?$|^summary\b|^all\s+departments?\b/i;
const EXERCISE_CUE = /\b(?:vlookup|xlookup|hlookup|lookup\s*(?:table|value|id|exercise)?|index\s*\/\s*match|exercise|practice|question|task\s*\d*|try\s+it|your\s+answer|enter\s+(?:id|name|value)|find\s+the)\b/i;
const NOTE_CUE = /^(?:note|notes|tip|tips|hint|instructions?|example|warning|legend|source|disclaimer|chapter)\b[:\-]?/i;
const FORMULA_ERROR_OR_EXPR = /^(?:=|[#](?:N\/A|REF!|VALUE!|NAME\?|DIV\/0!|NUM!|NULL!))/i;
const DATE_STRING = /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4}|\d{1,2}[-\s](?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-\s]\d{2,4})$/i;
const NUMBER_LIKE = /^[+-]?(?:[$€£₹]\s*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*%)?$/;
const BOOL_LIKE = /^(?:true|false|yes|no)$/i;

/** Resolve a zero-based data row back to its source coordinate. */
export function worksheetRow(index:number, options?:{startRow?:number;excludeRows?:number[]}, header=1) {
  const first = options?.startRow ?? header+1;
  let row = first+index;
  for (const skip of options?.excludeRows ?? []) if (skip>=first && skip<=row) row++;
  return row;
}

export function columnLetters(colOneBased: number): string {
  let n = Math.max(1, colOneBased);
  let out = "";
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function formatExcelRange(rowStart: number, colStart: number, rowEnd: number, colEnd: number): string {
  return `${columnLetters(colStart)}${rowStart}:${columnLetters(colEnd)}${rowEnd}`;
}

function isEmptyCell(value: WorkbookCell): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  return false;
}

function cellText(value: WorkbookCell): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  return String(value).trim();
}

type CellKind = "empty" | "number" | "date" | "boolean" | "formula" | "email" | "text";

function classifyCell(value: WorkbookCell): CellKind {
  if (isEmptyCell(value)) return "empty";
  if (typeof value === "number") return Number.isFinite(value) ? "number" : "empty";
  if (typeof value === "boolean") return "boolean";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "empty" : "date";
  const text = String(value).trim();
  if (!text) return "empty";
  if (FORMULA_ERROR_OR_EXPR.test(text)) return "formula";
  if (BOOL_LIKE.test(text)) return "boolean";
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return "email";
  if (DATE_STRING.test(text)) return "date";
  if (NUMBER_LIKE.test(text)) return "number";
  return "text";
}

function isHeaderTextCandidate(value: WorkbookCell): boolean {
  if (isEmptyCell(value) || value instanceof Date || typeof value === "number" || typeof value === "boolean") return false;
  const text = cellText(value);
  if (!text || text.length > 64) return false;
  if (FORMULA_ERROR_OR_EXPR.test(text)) return false;
  if (NUMBER_LIKE.test(text) || DATE_STRING.test(text) || BOOL_LIKE.test(text)) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return false;
  return /[a-zA-Z]/.test(text);
}

function dedupeRegionHeaders(values: string[]): string[] {
  const seen = new Map<string, number>();
  return values.map((raw, index) => {
    const cleaned = raw.replace(/\s+/g, " ").trim() || `column_${index + 1}`;
    const key = cleaned.toLowerCase();
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    return count === 0 ? cleaned : `${cleaned} ${count + 1}`;
  });
}

function numericValue(value: WorkbookCell): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const text = cellText(value);
  if (!text || !NUMBER_LIKE.test(text)) return null;
  const parsed = Number(text.replace(/[$€£₹,\s%]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

interface Box {
  r1: number; // 0-based inclusive
  r2: number; // 0-based inclusive
  c1: number; // 0-based inclusive
  c2: number; // 0-based inclusive
  prologues: string[];
}

function nonEmptyColsInRow(rows: WorkbookCell[][], r: number, c1: number, c2: number): number[] {
  const row = rows[r] ?? [];
  const cols: number[] = [];
  for (let c = c1; c <= c2; c++) {
    if (!isEmptyCell(row[c])) cols.push(c);
  }
  return cols;
}

function tightBounds(rows: WorkbookCell[][], box: Box): Box | null {
  let rMin = box.r2 + 1;
  let rMax = box.r1 - 1;
  let cMin = box.c2 + 1;
  let cMax = box.c1 - 1;
  for (let r = box.r1; r <= box.r2; r++) {
    const row = rows[r] ?? [];
    for (let c = box.c1; c <= box.c2; c++) {
      if (!isEmptyCell(row[c])) {
        if (r < rMin) rMin = r;
        if (r > rMax) rMax = r;
        if (c < cMin) cMin = c;
        if (c > cMax) cMax = c;
      }
    }
  }
  if (rMax < rMin || cMax < cMin) return null;
  return { r1: rMin, r2: rMax, c1: cMin, c2: cMax, prologues: box.prologues };
}

function splitVerticalBands(rows: WorkbookCell[][], box: Box): Box[] {
  const tight = tightBounds(rows, box);
  if (!tight) return [];

  const rowHasData: boolean[] = [];
  for (let r = tight.r1; r <= tight.r2; r++) {
    rowHasData.push(nonEmptyColsInRow(rows, r, tight.c1, tight.c2).length > 0);
  }

  const rawBands: Box[] = [];
  let start: number | null = null;
  for (let i = 0; i < rowHasData.length; i++) {
    if (rowHasData[i] && start === null) start = tight.r1 + i;
    if (!rowHasData[i] && start !== null) {
      rawBands.push({ r1: start, r2: tight.r1 + i - 1, c1: tight.c1, c2: tight.c2, prologues: [] });
      start = null;
    }
  }
  if (start !== null) rawBands.push({ r1: start, r2: tight.r2, c1: tight.c1, c2: tight.c2, prologues: [] });

  // Merge bands separated by 1-2 blank rows only if upper is multi-row tabular and lower looks like continuation data (not a new header/summary)
  const merged: Box[] = [];
  for (const band of rawBands) {
    const prev = merged[merged.length - 1];
    if (!prev) {
      merged.push(band);
      continue;
    }
    const gap = band.r1 - prev.r2 - 1;
    const prevHeight = prev.r2 - prev.r1 + 1;
    const prevCols = nonEmptyColsInRow(rows, prev.r1, prev.c1, prev.c2);
    const prevNextCols = prev.r1 + 1 <= prev.r2 ? nonEmptyColsInRow(rows, prev.r1 + 1, prev.c1, prev.c2) : [];
    const bandFirstCols = nonEmptyColsInRow(rows, band.r1, band.c1, band.c2);

    const prevWide = Math.max(prevCols.length, prevNextCols.length) >= 2 && prevHeight >= 2;
    const sameLeftEdge = bandFirstCols.length > 0 && prevNextCols.length > 0 && Math.abs(bandFirstCols[0] - prevNextCols[0]) <= 1;
    const firstRowLooksSummary = bandFirstCols.some(c => SUMMARY_LABEL.test(cellText((rows[band.r1] ?? [])[c])));
    const firstRowHeaderRatio = bandFirstCols.filter(c => isHeaderTextCandidate((rows[band.r1] ?? [])[c])).length / Math.max(1, bandFirstCols.length);
    const bandLooksContinuationData = firstRowHeaderRatio < 0.7 && !firstRowLooksSummary;

    if (gap <= 2 && prevWide && sameLeftEdge && bandLooksContinuationData) {
      prev.r2 = band.r2;
    } else {
      merged.push(band);
    }
  }

  // Peel standalone top 1-row banner prologues before wide multi-column bands
  const finalBands: Box[] = [];
  let pendingPrologues = [...tight.prologues];
  for (let i = 0; i < merged.length; i++) {
    const band = merged[i];
    const height = band.r2 - band.r1 + 1;
    const firstCols = nonEmptyColsInRow(rows, band.r1, band.c1, band.c2);
    const next = merged[i + 1];
    if (height === 1 && firstCols.length <= 2 && next) {
      const nextCols = nonEmptyColsInRow(rows, next.r1, next.c1, next.c2);
      const txt = firstCols.map(c => cellText((rows[band.r1] ?? [])[c])).filter(Boolean).join(" — ");
      if (nextCols.length >= 2 || NOTE_CUE.test(txt) || txt.length > 0) {
        pendingPrologues.push(txt);
        continue;
      }
    }
    finalBands.push({ ...band, prologues: [...pendingPrologues, ...band.prologues] });
    pendingPrologues = [];
  }
  if (pendingPrologues.length) {
    // Re-attach leftover banner rows if no following data band absorbed them
    const lastStart = merged.length ? merged[merged.length - 1].r1 : tight.r1;
    finalBands.push({ r1: lastStart, r2: tight.r2, c1: tight.c1, c2: tight.c2, prologues: [] });
  }
  return finalBands;
}

function splitHorizontalBlocks(rows: WorkbookCell[][], box: Box): Box[] {
  const tight = tightBounds(rows, box);
  if (!tight) return [];

  // Peel leading single-cell title banner rows inside a wide box before scanning empty separator columns
  let rTop = tight.r1;
  const localPrologues = [...tight.prologues];
  while (rTop + 1 <= tight.r2) {
    const rowCols = nonEmptyColsInRow(rows, rTop, tight.c1, tight.c2);
    const nextCols = nonEmptyColsInRow(rows, rTop + 1, tight.c1, tight.c2);
    const row2Cols = rTop + 2 <= tight.r2 ? nonEmptyColsInRow(rows, rTop + 2, tight.c1, tight.c2) : [];
    const downstreamWidth = Math.max(nextCols.length, row2Cols.length);
    if (rowCols.length === 1 && downstreamWidth >= 3) {
      const text = cellText((rows[rTop] ?? [])[rowCols[0]]);
      localPrologues.push(text);
      rTop++;
      continue;
    }
    break;
  }

  const colHasData: boolean[] = [];
  for (let c = tight.c1; c <= tight.c2; c++) {
    let filled = false;
    for (let r = rTop; r <= tight.r2; r++) {
      if (!isEmptyCell((rows[r] ?? [])[c])) {
        filled = true;
        break;
      }
    }
    colHasData.push(filled);
  }

  const colBlocks: Box[] = [];
  let cStart: number | null = null;
  for (let i = 0; i < colHasData.length; i++) {
    if (colHasData[i] && cStart === null) cStart = tight.c1 + i;
    if (!colHasData[i] && cStart !== null) {
      colBlocks.push({
        r1: rTop,
        r2: tight.r2,
        c1: cStart,
        c2: tight.c1 + i - 1,
        prologues: colBlocks.length === 0 ? localPrologues : [],
      });
      cStart = null;
    }
  }
  if (cStart !== null) {
    colBlocks.push({
      r1: rTop,
      r2: tight.r2,
      c1: cStart,
      c2: tight.c2,
      prologues: colBlocks.length === 0 ? localPrologues : [],
    });
  }
  return colBlocks.map(b => tightBounds(rows, b)).filter((b): b is Box => Boolean(b));
}

function segmentBoxes(rows: WorkbookCell[][]): Box[] {
  let maxCol = 0;
  for (const row of rows) maxCol = Math.max(maxCol, row.length);
  if (!rows.length || !maxCol) return [];

  const root: Box = { r1: 0, r2: rows.length - 1, c1: 0, c2: maxCol - 1, prologues: [] };
  const result: Box[] = [];

  for (const band of splitVerticalBands(rows, root)) {
    const xBlocks = splitHorizontalBlocks(rows, band);
    if (xBlocks.length <= 1) {
      result.push(...xBlocks);
      continue;
    }
    for (const xb of xBlocks) {
      const subBands = splitVerticalBands(rows, xb);
      for (const sb of subBands) {
        result.push(...splitHorizontalBlocks(rows, sb));
      }
    }
  }
  return result;
}

interface HeaderDetection {
  headerRowIdx: number; // -1 for no reliable header
  headerRowIndices: number[]; // 0-based worksheet rows combined into headers
  dataStartIdx: number;
  headers: string[];
  title?: string;
  confidence: number;
  ambiguous: boolean;
}

function rowKinds(rows: WorkbookCell[][], r: number, c1: number, c2: number): CellKind[] {
  const row = rows[r] ?? [];
  const out: CellKind[] = [];
  for (let c = c1; c <= c2; c++) out.push(classifyCell(row[c]));
  return out;
}

function detectRegionHeader(rows: WorkbookCell[][], box: Box): HeaderDetection {
  const width = box.c2 - box.c1 + 1;
  const height = box.r2 - box.r1 + 1;
  const scanLimit = Math.min(box.r2, box.r1 + 14);
  const localTitleParts = [...box.prologues];

  // Skip leading sparse title/note lines inside the box itself
  let firstDenseRow = box.r1;
  while (firstDenseRow + 1 <= scanLimit) {
    const cols = nonEmptyColsInRow(rows, firstDenseRow, box.c1, box.c2);
    const nextCols = nonEmptyColsInRow(rows, firstDenseRow + 1, box.c1, box.c2);
    if (cols.length <= Math.max(1, Math.floor(width * 0.35)) && nextCols.length >= Math.max(2, cols.length + 1)) {
      const txt = cols.map(c => cellText((rows[firstDenseRow] ?? [])[c])).filter(Boolean).join(" — ");
      if (txt) localTitleParts.push(txt);
      firstDenseRow++;
      continue;
    }
    break;
  }

  const title = localTitleParts.filter(Boolean).join(" · ") || undefined;

  if (height === 1 || firstDenseRow === box.r2) {
    const r = firstDenseRow;
    const vals = Array.from({ length: width }, (_, i) => (rows[r] ?? [])[box.c1 + i]);
    const allHeaderText = vals.filter(v => !isEmptyCell(v)).every(isHeaderTextCandidate);
    if (allHeaderText && vals.some(v => !isEmptyCell(v))) {
      return {
        headerRowIdx: r,
        headerRowIndices: [r],
        dataStartIdx: r + 1,
        headers: dedupeRegionHeaders(vals.map(cellText)),
        title,
        confidence: 0.72,
        ambiguous: false,
      };
    }
    return {
      headerRowIdx: -1,
      headerRowIndices: [],
      dataStartIdx: r,
      headers: dedupeRegionHeaders(Array.from({ length: width }, () => "")),
      title,
      confidence: 0.5,
      ambiguous: true,
    };
  }

  // Score candidate header rows in [firstDenseRow .. min(box.r2 - 1, firstDenseRow + 6)]
  let bestScore = -Infinity;
  let bestRow = firstDenseRow;
  let bestMultiRow = false;

  for (let r = firstDenseRow; r <= Math.min(box.r2 - 1, firstDenseRow + 6); r++) {
    const row = rows[r] ?? [];
    const filledIndices: number[] = [];
    for (let c = box.c1; c <= box.c2; c++) {
      if (!isEmptyCell(row[c])) filledIndices.push(c);
    }
    if (!filledIndices.length) continue;

    const headerTextCount = filledIndices.filter(c => isHeaderTextCandidate(row[c])).length;
    const textLabels = filledIndices.map(c => cellText(row[c]).toLowerCase()).filter(Boolean);
    const uniqueRatio = new Set(textLabels).size / Math.max(1, textLabels.length);
    const fillRatio = filledIndices.length / width;

    // Look at the immediate data row(s) below candidate r (or r+2 if merged 2-row header)
    const nextRow = rows[r + 1] ?? [];
    const nextKinds = rowKinds(rows, r + 1, box.c1, box.c2);
    const nextNonText = nextKinds.filter(k => k === "number" || k === "date" || k === "boolean" || k === "email" || k === "formula").length;
    const nextFilled = nextKinds.filter(k => k !== "empty").length;
    const nextAllPureNumberOrDate = nextFilled > 0 && nextNonText === nextFilled;
    const currAllPureNumberOrDate = filledIndices.length > 0 && headerTextCount === 0;

    if (currAllPureNumberOrDate && nextAllPureNumberOrDate) {
      // Both rows look like pure numeric/date values (e.g. headerless CSV "100,200\n300,400")
      continue;
    }

    // Detect multi-row / merged super-header (parent group headers spanning child subheaders above data row r+2)
    let isTwoRowParent = false;
    let effectiveHeaderCount = headerTextCount;
    let effectiveFill = fillRatio;
    let effectiveDataNonText = nextNonText;
    if (r + 2 <= box.r2 && filledIndices.length >= 2) {
      const nextFilledIndices = nonEmptyColsInRow(rows, r + 1, box.c1, box.c2);
      const nextHeaderText = nextFilledIndices.filter(c => isHeaderTextCandidate(nextRow[c])).length;
      const row2Kinds = rowKinds(rows, r + 2, box.c1, box.c2);
      const row2NonText = row2Kinds.filter(k => k === "number" || k === "date" || k === "boolean" || k === "email" || k === "formula").length;
      const hasMergedGaps = r === firstDenseRow && fillRatio < 0.78 && nextFilledIndices.length > filledIndices.length;
      const nextLooksSubheader = nextHeaderText >= nextFilledIndices.length * 0.75 && nextFilledIndices.length >= 2
        && (hasMergedGaps || nextFilledIndices.some(c => GENERIC_SUBHEADERS.has(cellText(nextRow[c]).toLowerCase())));
      if (nextLooksSubheader && (r === firstDenseRow || fillRatio === 1) && (row2NonText > 0 || hasMergedGaps)) {
        isTwoRowParent = true;
        effectiveHeaderCount = Math.max(headerTextCount, nextHeaderText);
        effectiveFill = Math.max(fillRatio, nextFilledIndices.length / width);
        effectiveDataNonText = row2NonText;
      }
    }

    let score = 0;
    // One missing value under an explicit key header is not a merged title.
    if (r === firstDenseRow && fillRatio === 1 && textLabels.some(label=>/\b(id|code|sku)$/.test(label))) score += 20;
    score += (effectiveHeaderCount / width) * 50;
    score += uniqueRatio * 20;
    score += effectiveFill * 15;
    if (effectiveDataNonText > 0) score += Math.min(25, (effectiveDataNonText / width) * 30);
    if (isTwoRowParent) score += 25;
    // Prefer topmost header if scores tie closely
    score -= (r - firstDenseRow) * 2;

    if (score > bestScore) {
      bestScore = score;
      bestRow = r;
      bestMultiRow = isTwoRowParent;
    }
  }

  // Verify if no row actually scored as a valid text header (e.g. all-numeric headerless file like numbers.csv)
  const candRow = rows[bestRow] ?? [];
  const candFilled = nonEmptyColsInRow(rows, bestRow, box.c1, box.c2);
  const candHeaderTextCount = candFilled.filter(c => isHeaderTextCandidate(candRow[c])).length;
  if (bestScore < 15 || candHeaderTextCount === 0) {
    return {
      headerRowIdx: -1,
      headerRowIndices: [],
      dataStartIdx: firstDenseRow,
      headers: dedupeRegionHeaders(Array.from({ length: width }, () => "")),
      title,
      confidence: candHeaderTextCount === 0 ? 0.92 : 0.4,
      ambiguous: candHeaderTextCount > 0,
    };
  }

  if (bestMultiRow && bestRow + 2 <= box.r2) {
    // Combine parent row (forward-filled across blank merged cells) and child row cleanly
    const parentRaw = Array.from({ length: width }, (_, i) => cellText((rows[bestRow] ?? [])[box.c1 + i]));
    const childRaw = Array.from({ length: width }, (_, i) => cellText((rows[bestRow + 1] ?? [])[box.c1 + i]));
    const parentFilled = [...parentRaw];
    for (let i = 1; i < width; i++) {
      if (!parentFilled[i] && parentFilled[i - 1]) parentFilled[i] = parentFilled[i - 1];
    }
    const childCounts = new Map<string, number>();
    for (const c of childRaw) {
      const k = c.toLowerCase();
      if (k) childCounts.set(k, (childCounts.get(k) ?? 0) + 1);
    }
    const combined = Array.from({ length: width }, (_, i) => {
      const parent = parentFilled[i];
      const child = childRaw[i];
      if (!child) return parent;
      if (!parent || parent.toLowerCase() === child.toLowerCase()) return child;
      const duplicatedChild = (childCounts.get(child.toLowerCase()) ?? 0) > 1;
      const genericChild = GENERIC_SUBHEADERS.has(child.toLowerCase());
      return duplicatedChild || genericChild ? `${parent} ${child}` : child;
    });
    return {
      headerRowIdx: bestRow + 1,
      headerRowIndices: [bestRow, bestRow + 1],
      dataStartIdx: bestRow + 2,
      headers: dedupeRegionHeaders(combined),
      title,
      confidence: 0.9,
      ambiguous: false,
    };
  }

  const headerTexts = Array.from({ length: width }, (_, i) => cellText((rows[bestRow] ?? [])[box.c1 + i]));
  const nextKinds = bestRow + 1 <= box.r2 ? rowKinds(rows, bestRow + 1, box.c1, box.c2) : [];
  const hasTypeContrast = nextKinds.some(k => k === "number" || k === "date" || k === "boolean" || k === "email");
  const confidence = Math.min(0.99, Math.max(0.45, bestScore / 100 + (hasTypeContrast ? 0.12 : 0)));
  const ambiguous = !hasTypeContrast && candHeaderTextCount < width * 0.7;

  return {
    headerRowIdx: bestRow,
    headerRowIndices: [bestRow],
    dataStartIdx: bestRow + 1,
    headers: dedupeRegionHeaders(headerTexts),
    title,
    confidence: Number(confidence.toFixed(2)),
    ambiguous,
  };
}

function detectFooterRows(
  rows: WorkbookCell[][],
  box: Box,
  dataStartIdx: number,
  headers: string[],
): { footerIndices: Set<number>; summaryNote?: string } {
  const footerIndices = new Set<number>();
  const labels: string[] = [];
  const totalDataSpan = box.r2 - dataStartIdx + 1;
  if (totalDataSpan < 3) return { footerIndices };

  for (let r = box.r2; r >= Math.max(dataStartIdx + 2, box.r2 - 2); r--) {
    const row = rows[r] ?? [];
    const filledCols = nonEmptyColsInRow(rows, r, box.c1, box.c2);
    if (!filledCols.length) continue;
    const texts = filledCols.map(c => cellText(row[c]));
    const summaryText = texts.find(t => SUMMARY_LABEL.test(t));

    // Also check if ID/leading date column is empty while numeric columns sum previous data rows cleanly
    const firstHeader = (headers[0] ?? "").toLowerCase();
    const firstCellEmpty = isEmptyCell(row[box.c1]);
    let matchesSum = false;
    if (firstCellEmpty || summaryText || /\b(id|date)\b/.test(firstHeader)) {
      let checkedCols = 0;
      let matchingCols = 0;
      for (let c = box.c1; c <= box.c2; c++) {
        const bottomNum = numericValue(row[c]);
        if (bottomNum === null) continue;
        let sumAbove = 0;
        let numCount = 0;
        for (let rr = dataStartIdx; rr < r; rr++) {
          if (footerIndices.has(rr)) continue;
          const v = numericValue((rows[rr] ?? [])[c]);
          if (v !== null) {
            sumAbove += v;
            numCount++;
          }
        }
        if (numCount >= 2 && Math.abs(sumAbove) > 0) {
          checkedCols++;
          if (Math.abs(bottomNum - sumAbove) <= Math.max(0.05, Math.abs(sumAbove) * 0.005)) {
            matchingCols++;
          }
        }
      }
      if (checkedCols >= 1 && matchingCols === checkedCols) matchesSum = true;
    }

    if (summaryText || matchesSum) {
      footerIndices.add(r);
      labels.push(summaryText || "calculated sum row");
    } else {
      break;
    }
  }

  if (!footerIndices.size) return { footerIndices };
  const labelList = Array.from(new Set(labels)).join(", ");
  return {
    footerIndices,
    summaryNote: `Excluded ${footerIndices.size} summary ${footerIndices.size === 1 ? "row" : "rows"} (${labelList}) at the bottom so totals aren't double-counted.`,
  };
}

function classifyBoxRole(
  rows: WorkbookCell[][],
  box: Box,
  header: HeaderDetection,
  recordCount: number,
  maxAnalyticalArea: number,
  regionCount: number,
): { role: DetectedRegionRole; reason: string; score: number; formulaCount: number } {
  const width = box.c2 - box.c1 + 1;
  let proseCells = 0;
  let formulaCount = 0;
  let exerciseHits = 0;
  let noteHits = 0;
  let blankInDataRows = 0;
  let totalDataCells = 0;

  const sampleText = [header.title ?? "", ...header.headers].join(" ");
  if (EXERCISE_CUE.test(sampleText)) exerciseHits += 2;
  if (NOTE_CUE.test(header.title ?? "")) noteHits++;

  for (let r = box.r1; r <= box.r2; r++) {
    const row = rows[r] ?? [];
    for (let c = box.c1; c <= box.c2; c++) {
      const txt = cellText(row[c]);
      if (r >= header.dataStartIdx) totalDataCells++;
      if (!txt) {
        if (r >= header.dataStartIdx) blankInDataRows++;
        continue;
      }
      if (FORMULA_ERROR_OR_EXPR.test(txt)) formulaCount++;
      if (EXERCISE_CUE.test(txt)) exerciseHits++;
      if (NOTE_CUE.test(txt)) noteHits++;
      if (txt.length > 48 && /\s/.test(txt)) proseCells++;
    }
  }

  const area = Math.max(1, recordCount) * width;
  const blankRatio = totalDataCells ? blankInDataRows / totalDataCells : 0;

  if (width === 1 && (proseCells > 0 || noteHits > 0 || (regionCount > 1 && recordCount <= 3))) {
    return {
      role: "note",
      reason: "Notes, instructions, or title text rather than a structured table.",
      score: 0,
      formulaCount,
    };
  }

  if (exerciseHits >= 2 || (formulaCount > 0 && regionCount > 1 && area < maxAnalyticalArea * 0.6)
    || (regionCount > 1 && width <= 3 && recordCount <= 8 && blankRatio >= 0.35)) {
    return {
      role: "exercise",
      reason: "Looks like an exercise, formula practice, or lookup helper area beside the main table.",
      score: 5,
      formulaCount,
    };
  }

  if (header.headerRowIdx >= 0 && header.headers.some(h => SUMMARY_LABEL.test(h)) && recordCount <= 6 && regionCount > 1) {
    return {
      role: "summary",
      reason: "Looks like a summary or KPI block derived from the main records.",
      score: 10,
      formulaCount,
    };
  }

  // Analytical score favors rich tabular grids with clean headers & multiple rows/columns
  let typedCols = 0;
  for (let c = box.c1; c <= box.c2; c++) {
    const kinds = new Set<CellKind>();
    for (let r = header.dataStartIdx; r <= Math.min(box.r2, header.dataStartIdx + 25); r++) {
      const k = classifyCell((rows[r] ?? [])[c]);
      if (k !== "empty") kinds.add(k);
    }
    if (kinds.size > 0) typedCols++;
  }

  const score = recordCount * 3 + width * 8 + typedCols * 6 + header.confidence * 30 - blankRatio * 20;
  return {
    role: "secondary",
    reason: recordCount > 0
      ? `Detected ${recordCount.toLocaleString()} records across ${width} columns.`
      : "Detected column headers with no records below.",
    score,
    formulaCount,
  };
}

function conciseRegionName(sheetName: string, header: HeaderDetection, index: number, totalCandidateBoxes: number): string {
  if (totalCandidateBoxes === 1) return sheetName;
  if (header.title && header.title.length <= 36) return header.title;
  return index === 0 ? `${sheetName} · Main table` : `${sheetName} · Block ${index + 1}`;
}

export function detectWorksheetStructure(sheetName: string, rawRows: WorkbookCell[][]): WorksheetStructure {
  let maxCol = 0;
  for (const row of rawRows) maxCol = Math.max(maxCol, row.length);
  const totalRows = rawRows.length;

  const boxes = segmentBoxes(rawRows);
  if (!boxes.length) {
    return {
      sheetName,
      totalRows,
      totalColumns: maxCol,
      regions: [],
      analyticalCount: 0,
      ambiguous: false,
    };
  }

  const prepped = boxes.map(box => {
    const header = detectRegionHeader(rawRows, box);
    const { footerIndices, summaryNote } = detectFooterRows(rawRows, box, header.dataStartIdx, header.headers);
    const excluded: number[] = [];
    let internalBlankRows = 0;
    let dataEndIdx = box.r2;
    let recordCount = 0;

    for (let r = header.dataStartIdx; r <= box.r2; r++) {
      if (footerIndices.has(r)) {
        excluded.push(r + 1);
        continue;
      }
      const cols = nonEmptyColsInRow(rawRows, r, box.c1, box.c2);
      if (!cols.length) {
        internalBlankRows++;
        excluded.push(r + 1);
        continue;
      }
      dataEndIdx = r;
      recordCount++;
    }
    if (recordCount === 0) dataEndIdx = header.dataStartIdx - 1;

    return {
      box,
      header,
      footerIndices,
      summaryNote,
      excluded,
      internalBlankRows,
      dataEndIdx,
      recordCount,
      area: Math.max(1, recordCount) * (box.c2 - box.c1 + 1),
    };
  });

  const maxAnalyticalArea = prepped.reduce((max, item) => Math.max(max, item.area), 0);

  const classified = prepped.map((item, idx) => {
    const assessment = classifyBoxRole(rawRows, item.box, item.header, item.recordCount, maxAnalyticalArea, prepped.length);
    return { ...item, assessment, idx };
  });

  // Identify strongest analytical candidate(s)
  const analytical = classified
    .filter(item => item.assessment.role === "secondary" && (item.recordCount > 0 || prepped.length === 1))
    .sort((a, b) => b.assessment.score - a.assessment.score);

  const best = analytical[0];
  const second = analytical[1];

  // If a secondary clean table is smaller but clearly a legitimate lookup/reference table vs comparable analytical table
  const comparableSecond = Boolean(
    best && second && second.recordCount >= 2 && second.box.c2 - second.box.c1 + 1 >= 2
    && second.assessment.score >= best.assessment.score * 0.55,
  );

  const regions: DetectedRegion[] = classified.map(item => {
    const isBest = best?.idx === item.idx;
    let role: DetectedRegionRole = item.assessment.role;
    let reason = item.assessment.reason;

    if (isBest) {
      role = "primary";
      reason = prepped.length > 1
        ? `Main data table (${item.recordCount.toLocaleString()} records, ${item.box.c2 - item.box.c1 + 1} columns).`
        : reason;
    } else if (role === "secondary" && best && item.area < best.area * 0.45 && item.recordCount >= 1) {
      role = "reference";
      reason = `Smaller supporting table (${item.recordCount.toLocaleString()} records, ${item.box.c2 - item.box.c1 + 1} columns).`;
    }

    const headerLabel = item.header.headerRowIndices.length > 1
      ? `Combined headers from rows ${item.header.headerRowIndices.map(r => r + 1).join("–")}`
      : item.header.headerRowIdx >= 0
        ? `Header detected on row ${item.header.headerRowIdx + 1}`
        : "No text header row detected";

    const selected = role === "primary";
    const rowStart = item.box.r1 + 1;
    const rowEnd = item.box.r2 + 1;
    const colStart = item.box.c1 + 1;
    const colEnd = item.box.c2 + 1;

    return {
      id: `${sheetName}::${formatExcelRange(rowStart, colStart, rowEnd, colEnd)}`,
      name: conciseRegionName(sheetName, item.header, item.idx, classified.length),
      role,
      rowStart,
      rowEnd,
      colStart,
      colEnd,
      range: formatExcelRange(rowStart, colStart, rowEnd, colEnd),
      headerRow: item.header.headerRowIdx >= 0 ? item.header.headerRowIdx + 1 : 0,
      headerRows: item.header.headerRowIndices.map(r => r + 1),
      dataStartRow: item.header.dataStartIdx + 1,
      dataEndRow: item.dataEndIdx + 1,
      excludedRows: item.excluded,
      headers: item.header.headers,
      rowCount: item.recordCount,
      columnCount: colEnd - colStart + 1,
      confidence: item.header.confidence,
      selected,
      reason: `${reason} ${headerLabel}.`,
      title: item.header.title,
      summaryNote: item.summaryNote,
      headerAmbiguous: item.header.ambiguous,
      footerRowsCount: item.footerIndices.size,
      internalBlankRows: item.internalBlankRows,
      formulaLikeCount: item.assessment.formulaCount,
    };
  });

  const ambiguous = Boolean(comparableSecond || (best && best.header.ambiguous));
  const ambiguityReason = comparableSecond
    ? "Multiple data tables were found on this worksheet. Confirm which table(s) you want to analyze."
    : best?.header.ambiguous
      ? "Header row placement looks uncertain. Verify whether row 1 should be treated as column names."
      : undefined;

  return {
    sheetName,
    totalRows,
    totalColumns: maxCol,
    title: best?.header.title ?? regions.find(r => r.title)?.title,
    regions,
    analyticalCount: analytical.length,
    ambiguous,
    ambiguityReason,
  };
}
