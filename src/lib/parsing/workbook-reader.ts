import type { decodeWorkbook } from "./read-workbook";

type Decoded = Awaited<ReturnType<typeof decodeWorkbook>>;

// Avoid worker startup and copying the cell matrix for small workbooks.
export async function readWorkbook(file: Blob, metadata = false, signal?: AbortSignal): Promise<Decoded> {
  signal?.throwIfAborted();
  if (file.size > 180_000 && typeof Worker !== "undefined") {
    let worker: Worker | undefined;
    try {
      worker = new Worker(new URL("./workbook.worker.ts", import.meta.url));
      const reader = worker;
      const decoded = await new Promise<Decoded | null>((resolve, reject) => {
        const abort = () => reject(signal?.reason);
        signal?.addEventListener("abort", abort, { once: true });
        const finish = (result: Decoded | null) => {
          signal?.removeEventListener("abort", abort);
          resolve(result);
        };
        reader.onmessage = event => finish(event.data);
        reader.onmessageerror = reader.onerror = () => finish(null);
        reader.postMessage({ file, metadata });
      });
      if (decoded) return decoded;
    } catch {
      signal?.throwIfAborted();
    } finally {
      worker?.terminate();
    }
  }
  const { decodeWorkbook } = await import("./read-workbook");
  return decodeWorkbook(file, metadata);
}
