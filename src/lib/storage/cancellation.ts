// Abort before the commit point, including while a write waits on another tab.
export function bindCancellation(
  transaction: { abort(): void; done: Promise<unknown> },
  signal?: AbortSignal,
) {
  if (!signal) return;
  const cancel = () => {
    try {
      transaction.abort();
    } catch {
      /* The browser already finalized this transaction. */
    }
  };
  const release = () => signal.removeEventListener("abort", cancel);
  void transaction.done.then(release, release);
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) {
    cancel();
    signal.throwIfAborted();
  }
}
