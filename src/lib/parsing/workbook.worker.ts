import { decodeWorkbook } from "./read-workbook";

self.onmessage = async ({ data }: MessageEvent<{ file: Blob; metadata: boolean }>) => {
  try {
    self.postMessage(await decodeWorkbook(data.file, data.metadata));
  } catch {
    self.postMessage(null);
  }
};
