import { strFromU8, unzipSync } from "fflate";
import type { WorkbookSheet } from "./import-parsers";

const safeFromCodePoint = (cp: number) =>
  Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "\uFFFD";

function decodeXmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replace(/&#(\d+);/g, (_, code) => safeFromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeFromCodePoint(parseInt(hex, 16)))
    .replaceAll("&amp;", "&");
}

function isTagBoundary(ch: string | undefined): boolean {
  return ch === ">" || ch === " " || ch === "\t" || ch === "\r" || ch === "\n" || ch === "/";
}

function extractTextRuns(xmlBlock: string): string {
  const cleaned = xmlBlock.replace(/<rPh\b[\s\S]*?<\/rPh>/gi, "");
  let out = "";
  let tCursor = 0;
  while (tCursor < cleaned.length) {
    const tStart = cleaned.indexOf("<t", tCursor);
    if (tStart === -1) break;
    if (!isTagBoundary(cleaned[tStart + 2])) {
      tCursor = tStart + 2;
      continue;
    }
    const gt = cleaned.indexOf(">", tStart);
    if (gt === -1) break;
    if (cleaned[gt - 1] === "/") {
      tCursor = gt + 1;
      continue;
    }
    const tEnd = cleaned.indexOf("</t>", gt);
    if (tEnd === -1) break;
    out += decodeXmlEntities(cleaned.slice(gt + 1, tEnd));
    tCursor = tEnd + 4;
  }
  return out;
}

function colIndexFromRef(ref: string): number {
  let col = 0;
  for (let i = 0; i < ref.length; i++) {
    const ch = ref.charCodeAt(i);
    if (ch >= 65 && ch <= 90) col = col * 26 + (ch - 64);
    else if (ch >= 97 && ch <= 122) col = col * 26 + (ch - 96);
    else break;
  }
  return Math.max(0, col - 1);
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let cursor = 0;
  while (cursor < xml.length) {
    const siStart = xml.indexOf("<si", cursor);
    if (siStart === -1) break;
    if (!isTagBoundary(xml[siStart + 3])) {
      cursor = siStart + 3;
      continue;
    }
    const siEnd = xml.indexOf("</si>", siStart);
    if (siEnd === -1) break;
    strings.push(extractTextRuns(xml.slice(siStart, siEnd)));
    cursor = siEnd + 5;
  }
  return strings;
}

const MAX_XLSX_ROWS = 1_048_576;
const MAX_XLSX_COLS = 16_384;
const MAX_XLSX_PADDED_CELLS = 5_000_000;

function parseSheetXmlIterative(xml: string, sharedStrings: string[]): (string | number | boolean | null)[][] {
  const rows: (string | number | boolean | null)[][] = [];
  let maxCols = 0;
  let cursor = 0;

  while (cursor < xml.length) {
    const rowStart = xml.indexOf("<row", cursor);
    if (rowStart === -1) break;
    if (!isTagBoundary(xml[rowStart + 4])) {
      cursor = rowStart + 4;
      continue;
    }
    const rowTagEnd = xml.indexOf(">", rowStart);
    if (rowTagEnd === -1) break;
    const selfClosingRow = xml[rowTagEnd - 1] === "/";
    const rowEnd = selfClosingRow ? rowTagEnd + 1 : xml.indexOf("</row>", rowTagEnd);
    if (rowEnd === -1) break;

    if (selfClosingRow) {
      if (rows.length >= MAX_XLSX_ROWS || (rows.length + 1) * Math.max(1, maxCols) > MAX_XLSX_PADDED_CELLS) {
        throw new Error("Worksheet exceeds browser row or cell safety limits.");
      }
      rows.push([]);
      cursor = rowEnd;
      continue;
    }

    const rowTag = xml.slice(rowStart, rowTagEnd);
    const rAttrMatch = rowTag.match(/\br="(\d+)"/i);
    const targetRowIdx = rAttrMatch ? Math.max(0, Number(rAttrMatch[1]) - 1) : rows.length;
    if (!Number.isSafeInteger(targetRowIdx) || targetRowIdx >= MAX_XLSX_ROWS) {
      throw new Error("Worksheet exceeds Excel's 1,048,576-row limit.");
    }
    if ((targetRowIdx + 1) * Math.max(1, maxCols) > MAX_XLSX_PADDED_CELLS) {
      throw new Error("Worksheet exceeds the 5,000,000-cell browser safety limit.");
    }
    while (rows.length < targetRowIdx) rows.push([]);

    const rowData: (string | number | boolean | null)[] = [];
    let cCursor = rowTagEnd + 1;
    let implicitCol = 0;

    while (cCursor < rowEnd) {
      const cStart = xml.indexOf("<c", cCursor);
      if (cStart === -1 || cStart >= rowEnd) break;
      if (!isTagBoundary(xml[cStart + 2])) {
        cCursor = cStart + 2;
        continue;
      }
      const cTagEnd = xml.indexOf(">", cStart);
      if (cTagEnd === -1 || cTagEnd >= rowEnd) break;
      const selfClosingCell = xml[cTagEnd - 1] === "/";
      const cEnd = selfClosingCell ? cTagEnd + 1 : xml.indexOf("</c>", cTagEnd);
      if (cEnd === -1 || cEnd > rowEnd) break;

      const cTag = xml.slice(cStart, cTagEnd);
      const refMatch = cTag.match(/\br="([A-Z]+\d+)"/i);
      const colIdx = refMatch ? colIndexFromRef(refMatch[1]) : implicitCol;
      if (!Number.isSafeInteger(colIdx) || colIdx >= MAX_XLSX_COLS) {
        throw new Error("Worksheet exceeds Excel's 16,384-column limit.");
      }
      implicitCol = colIdx + 1;

      if (!selfClosingCell) {
        const inner = xml.slice(cTagEnd + 1, cEnd);
        const typeMatch = cTag.match(/\bt="([^"]+)"/i);
        const cellType = typeMatch?.[1] ?? "";
        let value: string | number | boolean | null = null;

        if (cellType === "inlineStr") {
          value = extractTextRuns(inner);
        } else {
          let vStart = inner.indexOf("<v");
          while (vStart !== -1 && !isTagBoundary(inner[vStart + 2])) {
            vStart = inner.indexOf("<v", vStart + 2);
          }
          if (vStart !== -1) {
            const gt = inner.indexOf(">", vStart);
            const vEnd = gt !== -1 && inner[gt - 1] !== "/" ? inner.indexOf("</v>", gt) : -1;
            if (gt !== -1 && vEnd !== -1) {
              const rawText = decodeXmlEntities(inner.slice(gt + 1, vEnd));
              if (cellType === "s") {
                value = sharedStrings[Number(rawText)] ?? "";
              } else if (cellType === "b") {
                value = rawText === "1" || rawText.toLowerCase() === "true";
              } else if (cellType === "str" || cellType === "e") {
                value = rawText;
              } else {
                const n = Number(rawText);
                value = rawText !== "" && Number.isFinite(n) ? n : rawText;
              }
            }
          }
        }

        if (value !== null) {
          const nextMaxCols = Math.max(maxCols, colIdx + 1);
          if ((rows.length + 1) * nextMaxCols > MAX_XLSX_PADDED_CELLS) {
            throw new Error("Worksheet exceeds the 5,000,000-cell browser safety limit.");
          }
          while (rowData.length < colIdx) rowData.push(null);
          rowData[colIdx] = value;
          maxCols = nextMaxCols;
        }
      }

      cCursor = selfClosingCell ? cTagEnd + 1 : cEnd + 4;
    }

    rows.push(rowData);
    cursor = rowEnd + 6;
  }

  if (rows.length * maxCols > MAX_XLSX_PADDED_CELLS) {
    throw new Error("Worksheet exceeds the 5,000,000-cell browser safety limit.");
  }
  for (const row of rows) {
    while (row.length < maxCols) row.push(null);
  }
  return rows;
}

/**
 * Iterative, zero-recursion OOXML `.xlsx` worksheet reader used when large
 * single-line worksheet XML triggers call-stack overflow inside DOM/SAX parsers.
 */
export async function readXlsxIterativeFallback(file: Blob, simpleOnly = false): Promise<WorkbookSheet[]> {
  let complex = false;
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter(info) {
      if (simpleOnly && (/^xl\/(styles|sharedStrings)\.xml$/i.test(info.name) ||
        (/^xl\/worksheets\//i.test(info.name) && !/^xl\/worksheets\/sheet\d+\.xml$/i.test(info.name)))) complex = true;
      return (
        info.name === "xl/workbook.xml"
        || info.name === "xl/_rels/workbook.xml.rels"
        || info.name === "xl/sharedStrings.xml"
        || /^xl\/worksheets\/sheet\d+\.xml$/i.test(info.name)
      );
    },
  });

  if (complex) throw new Error("Use the full Excel reader for formatted worksheets.");
  const workbookXml = entries["xl/workbook.xml"] ? strFromU8(entries["xl/workbook.xml"]) : "";
  const relsXml = entries["xl/_rels/workbook.xml.rels"] ? strFromU8(entries["xl/_rels/workbook.xml.rels"]) : "";
  if (!workbookXml) throw new Error("Missing xl/workbook.xml inside .xlsx archive.");

  const relTargets = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b([^>]+)\/?>/gi)) {
    const attrs = m[1];
    const idMatch = attrs.match(/\bId="([^"]+)"/i);
    const targetMatch = attrs.match(/\bTarget="([^"]+)"/i);
    if (!idMatch || !targetMatch) continue;
    let target = decodeXmlEntities(targetMatch[1]).replace(/^\/+/, "");
    if (!target.startsWith("xl/")) target = "xl/" + target.replace(/^\.?\//, "");
    relTargets.set(idMatch[1], target);
  }

  const sharedStrings = entries["xl/sharedStrings.xml"]
    ? parseSharedStrings(strFromU8(entries["xl/sharedStrings.xml"]))
    : [];

  const sheets: WorkbookSheet[] = [];
  for (const m of workbookXml.matchAll(/<sheet\b([^>]+)\/?>/gi)) {
    const attrs = m[1];
    const nameMatch = attrs.match(/\bname="([^"]+)"/i);
    const ridMatch = attrs.match(/\br:id="([^"]+)"/i) ?? attrs.match(/\bid="([^"]+)"/i);
    if (!nameMatch || !ridMatch) continue;
    const sheetName = decodeXmlEntities(nameMatch[1]);
    const path = relTargets.get(ridMatch[1]);
    if (!path || !entries[path]) throw new Error("Missing worksheet data.");
    const xml = strFromU8(entries[path]);
    if (simpleOnly && (!xml.includes("<sheetData>") || /<\w+:|<f\b|<r\b|<mergeCell|<c\b[^>]*(?: s=| t="(?!inlineStr"|n"|b"))|<!\[CDATA|<row\b[^>]*\/>/.test(xml))) {
      throw new Error("Use the full Excel reader for complex cells.");
    }
    sheets.push({
      sheet: sheetName,
      data: parseSheetXmlIterative(xml, sharedStrings),
    });
  }

  if (!sheets.length || sheets.length !== Object.keys(entries).filter(k=>/^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).length) throw new Error("Incomplete sheet list.");
  return sheets;
}
