import { strFromU8, unzipSync } from "fflate";

export type CellValue = string | number | boolean | Date | null | undefined;
export interface WorkbookSheet {
  sheet: string;
  data: CellValue[][];
}

export type SupportedFormat =
  | "csv"
  | "tsv"
  | "txt"
  | "json"
  | "jsonl"
  | "ndjson"
  | "parquet"
  | "xlsx"
  | "ods"
  | "xml"
  | "pdf";

export type EncodingOption = "auto" | "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";

export function decodeBytes(bytes: Uint8Array, preferred: EncodingOption = "auto"): { text: string; encoding: string } {
  if (preferred !== "auto") {
    return { text: new TextDecoder(preferred, { fatal: false }).decode(bytes), encoding: preferred };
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
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 20);
  const candidates: ("," | "\t" | ";" | "|")[] = [",", "\t", ";", "|"];
  let bestDelim: "," | "\t" | ";" | "|" = ",";
  let bestScore = -1;

  for (const delim of candidates) {
    const widths = lines.map(l => splitDelimitedLine(l, delim).length);
    const freq = new Map<number, number>();
    for (const w of widths) if (w > 1) freq.set(w, (freq.get(w) ?? 0) + 1);
    const topFreq = Math.max(0, ...freq.values());
    const score = topFreq * 10 + (widths[0] > 1 ? widths[0] : 0);
    if (topFreq > 0 && score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  const first = lines[0] ? splitDelimitedLine(lines[0], bestDelim).map(c => c.trim()) : [];
  const second = lines[1] ? splitDelimitedLine(lines[1], bestDelim).map(c => c.trim()) : [];
  const numericLike = (s: string) => /^-?\d+(?:\.\d+)?$/.test(s);
  const firstAllNumeric = first.length > 0 && first.every(numericLike);
  const secondHasNumbers = second.some(numericLike);
  const hasHeader = lines.length <= 1 ? !firstAllNumeric : !(firstAllNumeric && secondHasNumbers);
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

function assertSafeXml(xmlText: string) {
  if (xmlText.length > 50 * 1024 * 1024) throw new Error("XML document exceeds the 50 MB local parse limit.");
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error("Blocked XML with DOCTYPE or ENTITY declarations for security.");
  }
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error("Malformed XML document.");
  }
  return doc;
}

export async function parseOdsWorkbook(blob: Blob): Promise<WorkbookSheet[]> {
  let entries: Record<string, Uint8Array>;
  try {
    let total = 0;
    entries = unzipSync(new Uint8Array(await blob.arrayBuffer()), {
      filter(info) {
        total += info.originalSize;
        if (total > 512 * 1024 * 1024) throw new Error("ODS archive exceeds the 512 MB uncompressed safety limit.");
        return info.name === "content.xml";
      },
    });
  } catch (e) {
    throw new Error(e instanceof Error && e.message.includes("512 MB") ? e.message : "Invalid or corrupted ODS spreadsheet.");
  }
  const raw = entries["content.xml"];
  if (!raw) throw new Error("Invalid ODS file: missing content.xml.");
  const doc = assertSafeXml(strFromU8(raw));
  const tables = Array.from(doc.getElementsByTagNameNS("*", "table"));
  if (!tables.length) throw new Error("No worksheets found inside ODS file.");

  const sheets: WorkbookSheet[] = [];
  for (let t = 0; t < tables.length; t++) {
    const tbl = tables[t];
    const name = tbl.getAttribute("table:name") || `Sheet${t + 1}`;
    const rows: CellValue[][] = [];
    const rowNodes = Array.from(tbl.children).filter(el => el.localName === "table-row");
    for (const rNode of rowNodes) {
      const rowRepeat = Math.min(1000, Number(rNode.getAttribute("table:number-rows-repeated") || 1));
      const cells: CellValue[] = [];
      const cellNodes = Array.from(rNode.children).filter(el => el.localName === "table-cell" || el.localName === "covered-table-cell");
      for (const cNode of cellNodes) {
        const colRepeat = Math.min(256, Number(cNode.getAttribute("table:number-columns-repeated") || 1));
        const valType = cNode.getAttribute("office:value-type");
        let val: CellValue = null;
        if (valType === "float" || valType === "currency" || valType === "percentage") {
          const n = cNode.getAttribute("office:value");
          val = n !== null ? Number(n) : cNode.textContent?.trim() || null;
        } else if (valType === "date") {
          val = cNode.getAttribute("office:date-value") || cNode.textContent?.trim() || null;
        } else if (valType === "boolean") {
          val = cNode.getAttribute("office:boolean-value") === "true";
        } else {
          const text = Array.from(cNode.getElementsByTagNameNS("*", "p")).map(p => p.textContent ?? "").join("\n").trim();
          val = text || null;
        }
        // Skip huge trailing empty cell repeats
        if (val === null && colRepeat > 32 && cNode === cellNodes[cellNodes.length - 1]) continue;
        for (let k = 0; k < colRepeat; k++) cells.push(val);
      }
      while (cells.length && cells[cells.length - 1] === null) cells.pop();
      if (!cells.length) continue;
      for (let r = 0; r < rowRepeat; r++) rows.push(cells.slice());
    }
    if (rows.length) sheets.push({ sheet: name, data: rows });
  }
  if (!sheets.length) throw new Error("All worksheets in the ODS file are empty.");
  return sheets;
}

export function parseXmlTables(text: string): WorkbookSheet[] {
  const doc = assertSafeXml(text);
  const root = doc.documentElement;
  if (!root) throw new Error("Empty XML document.");

  const groups = new Map<string, Element[]>();
  const visit = (parent: Element) => {
    const counts = new Map<string, Element[]>();
    for (const child of Array.from(parent.children)) {
      const list = counts.get(child.tagName) ?? [];
      list.push(child);
      counts.set(child.tagName, list);
    }
    for (const [tag, list] of counts) {
      if (list.length >= 2 && list.some(el => el.children.length > 0 || el.attributes.length > 0)) {
        const key = `${parent.tagName}/${tag}`;
        if (!groups.has(key)) groups.set(key, list);
      }
    }
    for (const child of Array.from(parent.children)) visit(child);
  };
  visit(root);

  if (!groups.size && root.children.length > 0) {
    const only = Array.from(root.children);
    groups.set(only[0].tagName, only);
  }
  if (!groups.size) throw new Error("No repeating tabular XML records found.");

  const sheets: WorkbookSheet[] = [];
  for (const [label, elements] of groups) {
    const headerSet = new Set<string>();
    const records: Record<string, string>[] = [];
    for (const el of elements) {
      const row: Record<string, string> = {};
      for (const attr of Array.from(el.attributes)) {
        const key = `@${attr.name}`;
        headerSet.add(key);
        row[key] = attr.value;
      }
      if (!el.children.length) {
        const textVal = el.textContent?.trim() ?? "";
        if (textVal) { headerSet.add("value"); row.value = textVal; }
      } else {
        for (const field of Array.from(el.children)) {
          headerSet.add(field.tagName);
          row[field.tagName] = field.textContent?.trim() ?? "";
        }
      }
      records.push(row);
    }
    const headers = dedupeHeaders(Array.from(headerSet));
    const rawKeys = Array.from(headerSet);
    if (!headers.length) continue;
    sheets.push({
      sheet: label,
      data: [headers, ...records.map(r => rawKeys.map(k => r[k] ?? ""))],
    });
  }
  if (!sheets.length) throw new Error("Could not extract tabular fields from XML.");
  return sheets;
}

export async function parsePdfTables(blob: Blob): Promise<WorkbookSheet[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const maxPages = Math.min(doc.numPages, 100);
  const sheets: WorkbookSheet[] = [];
  let totalTextItems = 0;

  try {
    for (let p = 1; p <= maxPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items = content.items
        .filter((it): it is typeof it & { str: string; transform: number[]; width: number } => "str" in it && Boolean(it.str.trim()))
        .map(it => ({
          text: it.str.trim(),
          x: it.transform[4],
          y: it.transform[5],
          width: it.width || it.str.length * 4,
        }));
      totalTextItems += items.length;
      if (items.length < 4) continue;

      // Group items into horizontal lines by y-coordinate
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines: { y: number; cells: { x: number; end: number; text: string }[] }[] = [];
      for (const item of items) {
        let line = lines.find(l => Math.abs(l.y - item.y) <= 3.5);
        if (!line) {
          line = { y: item.y, cells: [] };
          lines.push(line);
        }
        const prev = line.cells[line.cells.length - 1];
        if (prev && item.x - prev.end < 8) {
          prev.text += " " + item.text;
          prev.end = Math.max(prev.end, item.x + item.width);
        } else {
          line.cells.push({ x: item.x, end: item.x + item.width, text: item.text });
        }
      }

      // Extract contiguous multi-column blocks (>= 2 rows, >= 2 cells per row)
      let block: typeof lines = [];
      const flushBlock = () => {
        if (block.length >= 2) {
          const anchors: number[] = [];
          for (const l of block) {
            for (const c of l.cells) {
              if (!anchors.some(a => Math.abs(a - c.x) <= 18)) anchors.push(c.x);
            }
          }
          anchors.sort((a, b) => a - b);
          if (anchors.length >= 2) {
            const grid: CellValue[][] = block.map(l => {
              const row: string[] = new Array(anchors.length).fill("");
              for (const c of l.cells) {
                let best = 0;
                let dist = Infinity;
                anchors.forEach((a, idx) => {
                  const d = Math.abs(a - c.x);
                  if (d < dist) { dist = d; best = idx; }
                });
                row[best] = row[best] ? `${row[best]} ${c.text}` : c.text;
              }
              return row;
            });
            grid[0] = dedupeHeaders(grid[0].map(v => String(v ?? "")));
            sheets.push({ sheet: `Page ${p} · Table ${sheets.length + 1}`, data: grid });
          }
        }
        block = [];
      };

      for (const l of lines) {
        if (l.cells.length >= 2) block.push(l);
        else flushBlock();
      }
      flushBlock();
    }
  } finally {
    await task.destroy();
  }

  if (!totalTextItems) {
    throw new Error("No text layer found in PDF. Scanned image PDFs are not supported without OCR.");
  }
  if (!sheets.length) {
    throw new Error("No structured tables detected in this PDF.");
  }
  return sheets;
}

export async function validateFileHeader(file: File, ext: string) {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const ascii = new TextDecoder("ascii").decode(head);
  if (ext === "parquet" && !ascii.startsWith("PAR1")) {
    throw new Error("Invalid Parquet file (missing PAR1 header).");
  }
  if ((ext === "xlsx" || ext === "ods") && !(head[0] === 0x50 && head[1] === 0x4b)) {
    throw new Error(`Invalid ${ext.toUpperCase()} archive.`);
  }
  if (ext === "pdf" && !ascii.startsWith("%PDF-")) {
    throw new Error("Invalid PDF file (missing %PDF- signature).");
  }
}

export function detectPastedFormat(raw: string): "json" | "xml" | "csv" {
  const trimmed = raw.trim();
  if (trimmed.startsWith("<")) return "xml";
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) return "json";
  return "csv";
}

export async function computeFileFingerprint(blob: Blob): Promise<string> {
  const slice = await blob.slice(0, 64 * 1024 * 1024).arrayBuffer();
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const hash = await crypto.subtle.digest("SHA-256", slice);
    const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
    return `${hex}:${blob.size}`;
  }
  return `size:${blob.size}`;
}

const innerSupported = /\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx|ods|xml|pdf)$/i;

export async function extractZipDatasetFiles(blob: Blob): Promise<File[]> {
  let entries: Record<string, Uint8Array>;
  try {
    let total = 0;
    entries = unzipSync(new Uint8Array(await blob.arrayBuffer()), {
      filter(info) {
        total += info.originalSize;
        if (total > 512 * 1024 * 1024) throw new Error("ZIP archive exceeds the 512 MB uncompressed safety limit.");
        return info.originalSize > 0 && !info.name.startsWith("__MACOSX/") && !info.name.split("/").some(seg => seg.startsWith("._"));
      },
    });
  } catch (e) {
    throw new Error(e instanceof Error && e.message.includes("512 MB") ? e.message : "Invalid or corrupted ZIP archive.");
  }

  const out: File[] = [];
  for (const [entryPath, bytes] of Object.entries(entries)) {
    if (entryPath.includes("..") || entryPath.startsWith("/") || entryPath.startsWith("\\")) {
      throw new Error("Blocked unsafe archive entry path.");
    }
    const baseName = entryPath.split("/").pop() || entryPath;
    if (!innerSupported.test(baseName)) continue;
    out.push(new File([new Uint8Array(bytes)], baseName, { type: "application/octet-stream" }));
  }
  if (!out.length) throw new Error("No supported dataset files found inside this ZIP archive.");
  return out;
}

function flattenObject(obj: unknown, prefix = "", arrayMode: "stringify" | "expand" = "stringify"): Record<string, CellValue>[] {
  if (obj === null || typeof obj !== "object" || Array.isArray(obj)) {
    return [{ [prefix || "value"]: obj === undefined ? null : Array.isArray(obj) ? JSON.stringify(obj) : (obj as CellValue) }];
  }
  let rows: Record<string, CellValue>[] = [{}];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (Array.isArray(v)) {
      if (arrayMode === "expand" && v.length > 0) {
        const next: Record<string, CellValue>[] = [];
        for (const base of rows) {
          for (const item of v) {
            if (item && typeof item === "object" && !Array.isArray(item)) {
              for (const sub of flattenObject(item, key, arrayMode)) next.push({ ...base, ...sub });
            } else {
              next.push({ ...base, [key]: item === undefined ? null : (item as CellValue) });
            }
          }
        }
        rows = next;
      } else {
        rows = rows.map(r => ({ ...r, [key]: JSON.stringify(v) }));
      }
    } else if (v && typeof v === "object" && !(v instanceof Date)) {
      const subRows = flattenObject(v, key, arrayMode);
      const next: Record<string, CellValue>[] = [];
      for (const base of rows) {
        for (const sub of subRows) next.push({ ...base, ...sub });
      }
      rows = next;
    } else {
      rows = rows.map(r => ({ ...r, [key]: v === undefined ? null : (v as CellValue) }));
    }
    if (rows.length > 250_000) throw new Error("Expanded JSON exceeds 250,000 rows.");
  }
  return rows;
}

export function flattenJsonToCsvBytes(rawText: string, arrayMode: "stringify" | "expand" = "stringify"): { bytes: Uint8Array; hasNested: boolean } {
  const trimmed = rawText.trim();
  if (!trimmed) throw new Error("JSON file is empty.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Try JSONL / NDJSON line-by-line
    const lines = trimmed.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) throw new Error("Invalid JSON syntax.");
    try {
      parsed = lines.map(l => JSON.parse(l));
    } catch {
      throw new Error("Invalid JSON or JSONL syntax.");
    }
  }

  let items: unknown[];
  if (Array.isArray(parsed)) items = parsed;
  else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const candidate = ["data", "rows", "items", "records"].find(k => Array.isArray(obj[k]));
    items = candidate ? (obj[candidate] as unknown[]) : [obj];
  } else {
    throw new Error("JSON must contain an object or array of records.");
  }

  if (!items.length) throw new Error("No records found inside JSON.");
  const hasNested = items.some(it =>
    it && typeof it === "object" && Object.values(it as Record<string, unknown>).some(v => v && typeof v === "object"),
  );
  const flatRows = items.flatMap(it => flattenObject(it, "", arrayMode));
  const rawKeys = Array.from(new Set(flatRows.flatMap(r => Object.keys(r))));
  if (!rawKeys.length) throw new Error("No tabular columns found inside JSON.");
  const headers = dedupeHeaders(rawKeys);
  const csvRows: CellValue[][] = [headers, ...flatRows.map(r => rawKeys.map(k => r[k] ?? null))];
  return { bytes: rowsToCsvBytes(csvRows), hasNested };
}

export function checkSchemaCompatibility(
  previous: { name: string; type: string }[],
  next: { name: string; type: string }[],
) {
  const prevMap = new Map(previous.map(c => [c.name, c.type]));
  const nextMap = new Map(next.map(c => [c.name, c.type]));
  const missingColumns = previous.filter(c => !nextMap.has(c.name)).map(c => c.name);
  const addedColumns = next.filter(c => !prevMap.has(c.name)).map(c => c.name);
  const typeChanges = previous
    .filter(c => nextMap.has(c.name) && nextMap.get(c.name) !== c.type)
    .map(c => ({ name: c.name, from: c.type, to: nextMap.get(c.name)! }));
  return {
    compatible: missingColumns.length === 0,
    missingColumns,
    addedColumns,
    typeChanges,
  };
}
