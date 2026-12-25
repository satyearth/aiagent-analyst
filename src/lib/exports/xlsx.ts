import { Zip, ZipDeflate, strToU8 } from "fflate";
import type { AsyncDuckDBConnection } from "@duckdb/duckdb-wasm";

const xml = (v: string) =>
  v.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";

function column(i: number) {
  let s = "";
  for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

function cell(value: string | null, ref: string, type: string, styleIdx?: number) {
  if (value === null) return "";
  const sAttr = typeof styleIdx === "number" ? ` s="${styleIdx}"` : "";
  if (type === "BOOLEAN") {
    const boolVal = value.toLowerCase() === "true" || value === "1" ? 1 : 0;
    return `<c r="${ref}"${sAttr} t="b"><v>${boolVal}</v></c>`;
  }
  if (
    /INT|DECIMAL|DOUBLE|FLOAT|REAL|NUMBER/.test(type) &&
    /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(value) &&
    value.replace(/[^0-9]/g, "").length <= 15
  ) {
    return `<c r="${ref}"${sAttr}><v>${value}</v></c>`;
  }
  const safe = value
    .replace(/_x[0-9a-f]{4}_/gi, m => "_x005F_" + m.slice(1))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\r]/g, c => "_x" + c.charCodeAt(0).toString(16).padStart(4, "0") + "_");
  if (safe.length > 32767) {
    throw new Error("Excel cells support 32,767 characters. Use CSV, JSON or Parquet for this dataset.");
  }
  return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${xml(safe)}</t></is></c>`;
}

export async function workbookExport(
  conn: AsyncDuckDBConnection,
  sql: string,
  signal: AbortSignal,
  progress: (s: string) => void,
) {
  const desc = await conn.query("DESCRIBE (" + sql + ")");
  const fields = desc.toArray().map(r => ({ name: String(r.column_name), type: String(r.column_type) }));
  if (fields.length > 16384) throw new Error("Too many columns for Excel.");
  const parts: BlobPart[] = [];
  const zip = new Zip((err, chunk) => {
    if (err) throw err;
    parts.push(new Uint8Array(chunk));
  });
  function add(path: string, text: string) {
    const entry = new ZipDeflate(path);
    zip.add(entry);
    entry.push(strToU8(text), true);
  }
  add(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  );
  add("_rels/.rels", `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  add("xl/workbook.xml", `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  add("xl/_rels/workbook.xml.rels", `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`);
  const sheet = new ZipDeflate("xl/worksheets/sheet1.xml", { level: 3 });
  zip.add(sheet);
  const push = (s: string, end = false) => sheet.push(strToU8(s), end);
  const cols = fields.map((_, i) => column(i));
  let row = 1;
  push(`<worksheet xmlns="${main}"><sheetData><row r="1">${fields.map((f, i) => cell(f.name, cols[i] + "1", "VARCHAR")).join("")}</row>`);
  const stream = await conn.send("SELECT COLUMNS(*)::VARCHAR FROM (" + sql + ") exported", true);
  for await (const batch of stream) {
    const vectors = cols.map((_, i) => batch.getChildAt(i)!);
    let chunk = "";
    for (let j = 0; j < batch.numRows; j++) {
      signal.throwIfAborted();
      if (++row > 1048576) throw new Error("Excel sheet row limit reached. Choose CSV or Parquet.");
      chunk += '<row r="' + row + '">' + vectors.map((v, i) => cell(v.get(j), cols[i] + row, fields[i].type)).join("") + "</row>";
      if (chunk.length > 262144) {
        push(chunk);
        chunk = "";
        await new Promise(r => setTimeout(r, 0));
      }
    }
    if (chunk) push(chunk);
    progress((row - 1).toLocaleString() + " rows written");
  }
  push("</sheetData></worksheet>", true);
  zip.end();
  return new Blob(parts, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export interface WorkbookSheetSpec {
  name: string;
  columns: string[];
  rows: (string | null)[][];
  types?: string[];
  freezeHeader?: boolean;
  autoFilter?: boolean;
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const base = (raw.replace(/[\\/?*[\]:]/g, " ").trim() || "Sheet").slice(0, 28);
  let candidate = base;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base.slice(0, 24)} (${n++})`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export function multiSheetWorkbookExport(
  sheets: WorkbookSheetSpec[],
  signal?: AbortSignal,
): Blob {
  if (!sheets.length) throw new Error("At least one worksheet is required.");
  const parts: BlobPart[] = [];
  const zip = new Zip((err, chunk) => {
    if (err) throw err;
    parts.push(new Uint8Array(chunk));
  });
  const add = (path: string, text: string) => {
    const entry = new ZipDeflate(path, { level: 4 });
    zip.add(entry);
    entry.push(strToU8(text), true);
  };

  const usedNames = new Set<string>();
  const sheetNames = sheets.map(s => sanitizeSheetName(s.name, usedNames));

  const overrides = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    ...sheets.map((_, idx) => `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`),
  ].join("");
  add(
    "[Content_Types].xml",
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${overrides}</Types>`,
  );
  add("_rels/.rels", `<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);

  add(
    "xl/styles.xml",
    `<styleSheet xmlns="${main}">
      <fonts count="2">
        <font><sz val="10"/><name val="Calibri"/></font>
        <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
      </fonts>
      <fills count="3">
        <fill><patternFill patternType="none"/></fill>
        <fill><patternFill patternType="gray125"/></fill>
        <fill><patternFill patternType="solid"><fgColor rgb="FF5148C3"/></patternFill></fill>
      </fills>
      <borders count="1"><border/></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="3">
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
        <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
      </cellXfs>
    </styleSheet>`,
  );

  add(
    "xl/workbook.xml",
    `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheetNames
      .map((name, idx) => `<sheet name="${xml(name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
      .join("")}</sheets></workbook>`,
  );
  add(
    "xl/_rels/workbook.xml.rels",
    `<Relationships xmlns="${pkg}">${sheets
      .map((_, idx) => `<Relationship Id="rId${idx + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`)
      .join("")}<Relationship Id="rIdStyles" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
  );

  sheets.forEach((spec, idx) => {
    signal?.throwIfAborted();
    const cols = spec.columns.map((_, i) => column(i));
    const widths = spec.columns.map((c, cIdx) => {
      const maxCell = spec.rows.slice(0, 100).reduce((mx, r) => Math.max(mx, String(r[cIdx] ?? "").length), c.length);
      return `<col min="${cIdx + 1}" max="${cIdx + 1}" width="${Math.min(48, Math.max(12, maxCell + 4))}" customWidth="1"/>`;
    });
    const sheetViews = spec.freezeHeader
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : "";
    const rowXmls: string[] = [
      `<row r="1">${spec.columns.map((colName, cIdx) => cell(colName, cols[cIdx] + "1", "VARCHAR", 1)).join("")}</row>`,
    ];
    const maxRows = Math.min(spec.rows.length, 1048575);
    for (let rIdx = 0; rIdx < maxRows; rIdx++) {
      signal?.throwIfAborted();
      const rowNum = rIdx + 2;
      const r = spec.rows[rIdx];
      rowXmls.push(
        `<row r="${rowNum}">${spec.columns
          .map((_, cIdx) => {
            const val = r[cIdx] ?? null;
            const inferredType = spec.types?.[cIdx] ?? (val !== null && /^-?\d+\.\d+$/.test(val) ? "DOUBLE" : "VARCHAR");
            const numFmtStyle = /DOUBLE|DECIMAL|FLOAT|REAL/.test(inferredType) && val !== null && /^-?\d+(\.\d+)?$/.test(val) ? 2 : undefined;
            return cell(val, cols[cIdx] + rowNum, inferredType, numFmtStyle);
          })
          .join("")}</row>`,
      );
    }
    const lastCol = cols[cols.length - 1] || "A";
    const autoFilter = spec.autoFilter && spec.columns.length ? `<autoFilter ref="A1:${lastCol}${maxRows + 1}"/>` : "";
    const sheetXml = `<worksheet xmlns="${main}">${sheetViews}<cols>${widths.join("")}</cols><sheetData>${rowXmls.join("")}</sheetData>${autoFilter}</worksheet>`;
    add(`xl/worksheets/sheet${idx + 1}.xml`, sheetXml);
  });

  zip.end();
  return new Blob(parts, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
