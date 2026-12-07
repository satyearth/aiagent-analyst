import type { Dataset } from "@/lib/storage/catalog";

export function findRootDataset(datasets: Dataset[], current: Dataset): Dataset {
  const byId = new Map(datasets.map(d => [d.id, d]));
  let cursor: Dataset | undefined = current;
  const visited = new Set<string>();
  while (cursor?.parentId && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    const parent = byId.get(cursor.parentId);
    if (!parent) break;
    cursor = parent;
  }
  return cursor ?? current;
}

export function isNumericCol(type: string) {
  return /INT|DOUBLE|FLOAT|DECIMAL|REAL|HUGEINT/i.test(type);
}

export function isIdLikeCol(name: string) {
  return /\b(id|code|zip|postal|year|phone|no|number|sku)\b/i.test(name);
}

export function formatExcelDisplay(raw: string | null, type: string, colName: string): string {
  if (raw === null || raw === "") return "";
  const isoMidnight = raw.match(/^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.\d+)?Z?$/);
  if (isoMidnight) return isoMidnight[1];
  const timestamp = raw.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):\d{2}(?:\.\d+)?Z?$/);
  if (timestamp) return `${timestamp[1]} ${timestamp[2]}`;
  if (isNumericCol(type) && !isIdLikeCol(colName) && /^-?\d+(?:\.\d+)?$/.test(raw)) {
    const n = Number(raw);
    if (Number.isFinite(n)) return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
  }
  return raw;
}
