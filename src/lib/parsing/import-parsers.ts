export type CellValue = string | number | boolean | Date | null | undefined;
export interface WorkbookSheet {
  sheet: string;
  data: CellValue[][];
}

export type SupportedFormat = "csv" | "tsv" | "txt" | "parquet" | "xlsx";

export type EncodingOption = "auto" | "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";

export function decodeBytes(bytes: Uint8Array, preferred: EncodingOption = "auto"): { text: string; encoding: string } {
  if (preferred !== "auto") {
    let view = bytes;
    if (preferred === "utf-8" && bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      view = bytes.subarray(3);
    } else if (preferred === "utf-16le" && bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      view = bytes.subarray(2);
    } else if (preferred === "utf-16be" && bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      view = bytes.subarray(2);
    }
    return { text: new TextDecoder(preferred, { fatal: false }).decode(view), encoding: preferred };
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "utf-8" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), encoding: "utf-16le" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder("utf-16be").decode(bytes.subarray(2)), encoding: "utf-16be" };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252" };
  }
}

export function splitDelimitedRecords(text: string, delim: string, maxRecords?: number): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;

  const pushCell = () => {
    row.push(cur);
    cur = "";
  };

  const pushRow = () => {
    pushCell();
    if (row.some(cell => cell.trim() !== "")) records.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      pushCell();
    } else if ((ch === "\r" || ch === "\n") && !inQuotes) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      pushRow();
      if (maxRecords && records.length >= maxRecords) return records;
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    pushRow();
  }
  return records;
}

export function splitDelimitedLine(line: string, delim: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delim && !inQuotes) {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

export function detectDelimitedMeta(text: string): { delimiter: "," | "\t" | ";" | "|"; hasHeader: boolean; duplicateHeaders: boolean } {
  const sample = text.slice(0, 65536);
  const candidates: ("," | "\t" | ";" | "|")[] = [",", "\t", ";", "|"];
  let bestDelim: "," | "\t" | ";" | "|" = ",";
  let bestScore = -1;
  let bestRecords: string[][] = [];

  for (const delim of candidates) {
    const records = splitDelimitedRecords(sample, delim, 20);
    const widths = records.map(r => r.length);
    const freq = new Map<number, number>();
    for (const w of widths) if (w > 1) freq.set(w, (freq.get(w) ?? 0) + 1);
    const topFreq = Math.max(0, ...freq.values());
    const score = topFreq * 10 + (widths[0] > 1 ? widths[0] : 0);
    if (topFreq > 0 && score > bestScore) {
      bestScore = score;
      bestDelim = delim;
      bestRecords = records;
    }
  }

  if (!bestRecords.length) bestRecords = splitDelimitedRecords(sample, bestDelim, 20);
  const first = (bestRecords[0] ?? []).map(c => c.trim());
  const second = (bestRecords[1] ?? []).map(c => c.trim());
  const numericLike = (s: string) => /^-?\d+(?:\.\d+)?$/.test(s);
  const firstAllNumeric = first.length > 0 && first.every(numericLike);
  const secondHasNumbers = second.some(numericLike);
  const hasHeader = bestRecords.length <= 1 ? !firstAllNumeric : !(firstAllNumeric && secondHasNumbers);
  const seen = new Set<string>();
  let duplicateHeaders = false;
  for (const h of first) {
    const k = h.toLowerCase();
    if (!h || seen.has(k)) duplicateHeaders = true;
    seen.add(k);
  }
  return { delimiter: bestDelim, hasHeader, duplicateHeaders };
}

export function dedupeHeaders(raw: string[]): string[] {
  const seen = new Map<string, number>();
  return raw.map((name, i) => {
    const base = name.trim() || `column_${i + 1}`;
    const key = base.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    return count === 1 ? base : `${base}_${count}`;
  });
}

export function rowsToCsvBytes(rows: CellValue[][]): Uint8Array {
  const csv = rows.map(row => row.map(value => {
    if (value == null) return "";
    let text: string;
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      const midnight = value.getUTCHours() === 0 && value.getUTCMinutes() === 0
        && value.getUTCSeconds() === 0 && value.getUTCMilliseconds() === 0;
      text = midnight ? value.toISOString().slice(0, 10) : value.toISOString();
    } else {
      text = String(value);
    }
    return '"' + text.replaceAll('"', '""') + '"';
  }).join(",")).join("\n");
  return new TextEncoder().encode(csv);
}

export async function validateFileHeader(file: File, ext: string) {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const ascii = new TextDecoder("ascii").decode(head);
  if (ext === "parquet" && !ascii.startsWith("PAR1")) {
    throw new Error("Invalid Parquet file (missing PAR1 header).");
  }
  if (ext === "xlsx" && !(head[0] === 0x50 && head[1] === 0x4b)) {
    throw new Error("Invalid XLSX workbook.");
  }
}

const fingerprints = new WeakMap<Blob, Promise<string>>();
export function computeFileFingerprint(blob: Blob) {
  const cached = fingerprints.get(blob);
  if (cached) return cached;
  const result = fingerprint(blob);
  fingerprints.set(blob, result);
  void result.catch(() => fingerprints.delete(blob));
  return result;
}

async function fingerprint(blob: Blob): Promise<string> {
  const slice = await blob.slice(0, 64 * 1024 * 1024).arrayBuffer();
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const hash = await crypto.subtle.digest("SHA-256", slice);
    const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
    return `${hex}:${blob.size}`;
  }
  return `size:${blob.size}`;
}
