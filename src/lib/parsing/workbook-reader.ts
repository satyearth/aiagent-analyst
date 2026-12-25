import type { decodeWorkbook } from "./read-workbook";

type Decoded = Awaited<ReturnType<typeof decodeWorkbook>>;

type WorkerReply =
  | { ok: true; value: Decoded }
  | { ok: false; error: string; fatal?: boolean };

// Avoid worker startup and copying the cell matrix for small workbooks.
export async function readWorkbook(file: Blob, metadata = false, signal?: AbortSignal): Promise<Decoded> {
  signal?.throwIfAborted();
  if (file.size > 180_000 && typeof Worker !== "undefined") {
    let worker: Worker | undefined;
    let fatalError: Error | undefined;
    try {
      worker = new Worker(new URL("./workbook.worker.ts", import.meta.url));
      const reader = worker;
      const reply = await new Promise<WorkerReply | null>((resolve, reject) => {
        const abort = () => reject(signal?.reason);
        signal?.addEventListener("abort", abort, { once: true });
        const finish = (result: WorkerReply | null) => {
          signal?.removeEventListener("abort", abort);
          resolve(result);
        };
        reader.onmessage = event => finish(event.data as WorkerReply | null);
        reader.onmessageerror = reader.onerror = () => finish(null);
        reader.postMessage({ file, metadata });
      });
      if (reply?.ok) return reply.value;
      if (reply && !reply.ok && reply.fatal) fatalError = new Error(reply.error);
    } catch {
      signal?.throwIfAborted();
    } finally {
      worker?.terminate();
    }
    if (fatalError) throw fatalError;
  }
  const { decodeWorkbook } = await import("./read-workbook");
  return decodeWorkbook(file, metadata);
}
