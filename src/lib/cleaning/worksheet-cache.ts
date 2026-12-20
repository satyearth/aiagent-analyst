import type { Dataset } from "@/lib/storage/catalog";

// Edited sheets are immutable children. Replacements may retain the id but
// receive a new storage key. Share pending work as well as completed checks.
export function worksheetCache<T>(scan: (sheet: Dataset) => Promise<T>) {
  const entries = new Map<string, Promise<T>>();
  return (sheet: Dataset) => {
    const key = JSON.stringify([sheet.id, sheet.storageKey, sheet.fingerprint, sheet.step?.at,
      sheet.rowCount, sheet.columns, sheet.sheet, sheet.name]);
    const cached = entries.get(key);
    if (cached) return cached;
    if (entries.size >= 32) entries.delete(entries.keys().next().value!);
    const result = scan(sheet);
    entries.set(key, result);
    void result.catch(() => { if (entries.get(key) === result) entries.delete(key); });
    return result;
  };
}
