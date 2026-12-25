import { decodeWorkbook } from "./read-workbook";

const FATAL_ERROR_RE = /exceeds|compression|512 MiB|20,000|1,048,576|16,384|5,000,000|Invalid XLSX|safety limit/i;

self.onmessage = async ({ data }: MessageEvent<{ file: Blob; metadata: boolean }>) => {
  try {
    const value = await decodeWorkbook(data.file, data.metadata);
    self.postMessage({ ok: true, value });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    self.postMessage({ ok: false, error: message, fatal: FATAL_ERROR_RE.test(message) });
  }
};
