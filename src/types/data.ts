export interface QualityRule {
  id: string;
  name: string;
  kind: "required" | "range" | "categories" | "unique" | "regex" | "cross_column" | "date_order";
  column: string;
  secondColumn?: string;
  min?: string;
  max?: string;
  allowed?: string[];
  pattern?: string;
  operator?: "<=" | "<" | ">=" | ">" | "=" | "!=";
}

export interface ColumnProfileSummary {
  name: string;
  type: string;
  absent: number;
  emptyPct: number;
  validPct: number;
  unique: number;
  whitespace: number;
  outliers: number;
  inconsistent: number;
  expected: string;
  min?: string | null;
  max?: string | null;
  mean?: string | null;
  median?: string | null;
  mode?: string | null;
  stddev?: string | null;
  variance?: string | null;
  q1?: string | null;
  q3?: string | null;
  minLen?: number | null;
  avgLen?: number | null;
  maxLen?: number | null;
  dateFormat?: string | null;
  piiCount?: number;
  piiHints?: string[];
  topValues?: { value: string; count: number }[];
  histogram?: { bin: string; count: number }[];
  categoryVariants?: string[][];
  variantEdits?: number;
}

export interface ProfileSnapshot {
  computedAt: number;
  rowCount: number;
  colCount: number;
  emptyRows: number;
  emptyColumns: number;
  duplicates: number;
  fuzzyDuplicatesSampled: number;
  fuzzySampleSize: number;
  primaryKeyCandidates: string[];
  score: number | null;
  columns: ColumnProfileSummary[];
}

export interface ImportTemplate {
  id: string;
  name: string;
  delimiter?: "auto" | "," | "\t" | ";" | "|";
  encoding?: "auto" | "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";
  headerRow?: number;
  startRow?: number;
  maxRows?: number;
  colStart?: number;
  colEnd?: number;
  jsonArrayMode?: "stringify" | "expand";
}

export interface ImportHistoryEntry {
  id: string;
  datasetId: string;
  datasetName: string;
  fileName: string;
  format: string;
  sheet?: string;
  rows: number;
  columns: number;
  bytes: number;
  fingerprint?: string;
  importedAt: number;
}

export interface CleaningRecipe {
  id: string;
  name: string;
  steps: { op: string; column: string; value: string; replacement: string; keys?: string[]; orderBy?: string; threshold?: number }[];
  createdAt: number;
}

export interface PipelineStep {
  id: string;
  kind: "import" | "cleaning" | "transform" | "formula" | "append" | "join";
  label: string;
  createdAt: number;
  datasetId: string;
  dependsOn?: string[];
  params: Record<string, unknown>;
}

export interface PipelineDefinition {
  id: string;
  name: string;
  targetDatasetId: string;
  rootDatasetIds: string[];
  steps: PipelineStep[];
  createdAt: number;
  updatedAt: number;
}

export interface ModelRelationship {
  id: string;
  fromDatasetId: string;
  fromColumns: string[];
  toDatasetId: string;
  toColumns: string[];
  cardinality: "1:1" | "1:N" | "N:1" | "N:N";
  direction: "single" | "both";
  active: boolean;
}

export interface ModelMeasure {
  id: string;
  name: string;
  datasetId: string;
  expression: string;
  description?: string;
}

export interface DataModel {
  positions: Record<string, { x: number; y: number }>;
  roles: Record<string, "auto" | "fact" | "dimension" | "date">;
  relationships: ModelRelationship[];
  measures: ModelMeasure[];
}
