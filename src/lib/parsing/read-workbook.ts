import {unzipSync} from "fflate";
import type { WorkbookSheet } from "./import-parsers";
import { extractXlsxFormulaMeta, type SheetFormulaMeta } from "./xlsx-meta";

async function workbook(file: Blob): Promise<WorkbookSheet[]> {
  // Avoid building a DOM for large, plain tabular exports. Styled workbooks
  // require Excel number/date formats and always use the full reader.
  if (file.size > 180_000) {
    const { readXlsxIterativeFallback } = await import("@/lib/parsing/xlsx-fast-reader");
    try { return await readXlsxIterativeFallback(file, true); } catch { /* full reader below */ }
  }
  try {
    const { default: read } = await import("read-excel-file/browser");
    return await read(await file.arrayBuffer(), { trim: false });
  } catch (err) {
    if (err instanceof RangeError || (err instanceof Error && /call stack/i.test(err.message))) {
      const { readXlsxIterativeFallback } = await import("@/lib/parsing/xlsx-fast-reader");
      return readXlsxIterativeFallback(file);
    }
    throw err;
  }
}

export async function decodeWorkbook(file: Blob, metadata: boolean) {
  // Inspect the ZIP directory before either decoder allocates worksheet buffers.
  let expanded=0;
  let entries=0;
  unzipSync(new Uint8Array(await file.arrayBuffer()),{filter(entry){
    expanded+=entry.originalSize;
    if(++entries>20000 || expanded>512*1024*1024) throw new Error("Workbook exceeds 512 MiB expanded or 20,000 entries.");
    return false;
  }});
  const [sheets, formulas] = await Promise.all([
    workbook(file),
    metadata ? extractXlsxFormulaMeta(file).catch(() => new Map<string, SheetFormulaMeta>()) : undefined,
  ]);
  return { sheets, formulas };
}
