export const operations = [
  "Remove duplicates",
  "Deduplicate by columns",
  "Drop missing rows",
  "Fill missing values",
  "Trim whitespace",
  "Normalize spaces",
  "Lowercase",
  "Uppercase",
  "Title case",
  "Replace value",
  "Split column",
  "Merge columns",
  "Cap outliers (IQR)",
  "Remove outliers (IQR)",
  "Rename column",
  "Remove column",
  "Convert type",
] as const;
export type Operation = typeof operations[number];
export interface Step { op: Operation; column: string; value: string; replacement: string; keys?: string[] }
export const castTypes = ["DOUBLE", "BIGINT", "DATE", "BOOLEAN", "VARCHAR"];
