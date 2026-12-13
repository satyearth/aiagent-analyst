import { strFromU8, unzipSync } from "fflate";

export interface SheetFormulaMeta {
  /** Cell expressions indexed by "row1Based:col1Based" (0-based not used; 1-based Excel row/col) */
  formulas: Record<string, string>;
  formulaCount: number;
  missingCacheCount: number;
}

function colLettersToNumber(letters: string): number {
  let num = 0;
  for (let i = 0; i < letters.length; i++) {
    num = num * 26 + (letters.charCodeAt(i) - 64);
  }
  return num;
}

function parseCellAddress(ref: string): { row: number; col: number } | null {
  const m = ref.match(/^([A-Z]+)(\d+)$/i);
  if (!m) return null;
  return { row: Number(m[2]), col: colLettersToNumber(m[1].toUpperCase()) };
}

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

/**
 * Extracts original formula strings and detects missing cached values directly from
 * OOXML worksheet XML inside `.xlsx` archives without executing arbitrary macros/scripts.
 */
export async function extractXlsxFormulaMeta(file: Blob): Promise<Map<string, SheetFormulaMeta>> {
  const result = new Map<string, SheetFormulaMeta>();
  let entries: Record<string, Uint8Array>;
  try {
    let total = 0;
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter(info) {
        total += info.originalSize;
        if (total > 256 * 1024 * 1024) return false;
        return (
          info.name === "xl/workbook.xml"
          || info.name === "xl/_rels/workbook.xml.rels"
          || /^xl\/worksheets\/sheet\d+\.xml$/i.test(info.name)
        );
      },
    });
  } catch {
    return result;
  }

  const workbookXml = entries["xl/workbook.xml"] ? strFromU8(entries["xl/workbook.xml"]).replace(/<(\/?)\w+:/g, '<$1') : "";
  const relsXml = entries["xl/_rels/workbook.xml.rels"] ? strFromU8(entries["xl/_rels/workbook.xml.rels"]).replace(/<(\/?)\w+:/g, '<$1') : "";
  if (!workbookXml) return result;

  const relTargets = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/gi)) {
    const id = m[1];
    let target = m[2].replace(/^\/+/, "");
    if (!target.startsWith("xl/")) target = "xl/" + target.replace(/^\.?\//, "");
    relTargets.set(id, target);
  }

  const sheetFiles: { name: string; path: string }[] = [];
  for (const m of workbookXml.matchAll(/<sheet\b([^>]+)\/?>/gi)) {
    const attrs = m[1];
    const nameMatch = attrs.match(/\bname="([^"]+)"/i);
    const ridMatch = attrs.match(/\br:id="([^"]+)"/i) ?? attrs.match(/\bid="([^"]+)"/i);
    if (!nameMatch || !ridMatch) continue;
    const sheetName = decodeXmlEntities(nameMatch[1]);
    const path = relTargets.get(ridMatch[1]);
    if (path) sheetFiles.push({ name: sheetName, path });
  }

  for (const { name, path } of sheetFiles) {
    const rawSheet = entries[path];
    if (!rawSheet) continue;
    const source = strFromU8(rawSheet);
    const xml = /<\w+:worksheet\b/.test(source) ? source.replace(/<(\/?)\w+:/g, '<$1') : source;
    if (!xml.includes("<f")) continue;

    const formulas: Record<string, string> = {};
    let formulaCount = 0;
    let missingCacheCount = 0;

    // Fast targeted scan anchored on "<f" tags rather than regexing non-formula cells
    let cursor = 0;
    while (cursor < xml.length) {
      const fStart = xml.indexOf("<f", cursor);
      if (fStart === -1) break;
      const nextChar = xml[fStart + 2];
      if (nextChar !== ">" && nextChar !== " " && nextChar !== "\t" && nextChar !== "\r" && nextChar !== "\n") {
        cursor = fStart + 2;
        continue;
      }
      const cOpen = xml.lastIndexOf("<c", fStart);
      const cClose = xml.indexOf("</c>", fStart);
      if (cOpen === -1 || cClose === -1) {
        cursor = fStart + 2;
        continue;
      }
      const cellBlock = xml.slice(cOpen, cClose + 4);
      const fMatch = cellBlock.match(/<f\b[^>]*>([\s\S]*?)<\/f>/i);
      if (fMatch) {
        formulaCount++;
        const hasCached = /<v\b[^>]*>[^<]+<\/v>/i.test(cellBlock) || /<is\b[^>]*>[\s\S]*?<t\b[^>]*>[^<]+<\/t>/i.test(cellBlock);
        if (!hasCached) missingCacheCount++;
        if (formulaCount <= 2500) {
          const refMatch = cellBlock.match(/\br="([A-Z]+\d+)"/i);
          const addr = refMatch ? parseCellAddress(refMatch[1]) : null;
          if (addr) {
            formulas[`${addr.row}:${addr.col}`] = "=" + decodeXmlEntities(fMatch[1].trim());
          }
        }
      }
      cursor = cClose + 4;
    }

    if (formulaCount > 0) {
      result.set(name, { formulas, formulaCount, missingCacheCount });
    }
  }

  return result;
}
