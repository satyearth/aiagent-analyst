import type { Dataset } from "../storage/catalog";
import type { ModelRelationship } from "../../types/data";

export type WorkbookTableCategory =
  | "primary"
  | "lookup"
  | "reference"
  | "independent"
  | "duplicate"
  | "excluded_helper";

export interface TableClassification {
  dataset: Dataset;
  label: string;
  version: string;
  role: WorkbookTableCategory;
  reason: string;
  duplicateOf?: string;
}

function normalizedColumnSignature(ds: Dataset): Set<string> {
  return new Set((ds.columns ?? []).map(c => (c?.name ?? "").trim().toLowerCase()).filter(Boolean));
}

function columnOverlapRatio(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const col of a) if (b.has(col)) shared++;
  return shared / Math.max(a.size, b.size);
}

/**
 * Classifies all tables in an uploaded workbook so duplicate representations,
 * helper/exercise ranges, and summary blocks never double count or silently
 * override transactional sheets as the primary KPI source.
 */
export function classifyWorkbookTables(
  tables: Dataset[],
  relationships: ModelRelationship[] = [],
): {
  classifications: TableClassification[];
  usableTables: Dataset[];
  appendCandidates: string[];
} {
  const sigs = new Map(tables.map(t => [t.id, normalizedColumnSignature(t)]));
  const labelOf = (d: Dataset) => d.workbookTableName ?? d.sheet ?? d.name;
  const versionOf = (d: Dataset) => d.step?.label ?? "Original";
  const isHelperOrSummary = (d: Dataset) =>
    d.workbookTableRole === "exercise"
    || d.workbookTableRole === "note"
    || d.workbookTableRole === "summary"
    || /\b(summary|pivot|exercise|practice|vlookup|notes?|readme)\b/i.test(labelOf(d));

  const linkedLookupIds = new Set<string>();
  const linkedFactIds = new Set<string>();
  for (const r of relationships.filter(rel => rel.active)) {
    if (r.cardinality === "N:1") {
      linkedFactIds.add(r.fromDatasetId);
      linkedLookupIds.add(r.toDatasetId);
    } else if (r.cardinality === "1:N") {
      linkedLookupIds.add(r.fromDatasetId);
      linkedFactIds.add(r.toDatasetId);
    }
  }

  const classifications: TableClassification[] = [];
  const duplicateIds = new Set<string>();
  const appendCandidates: string[] = [];

  const priorityScore = (d: Dataset) => {
    let score = 0;
    if (d.parentId) score += 20;
    if (!isHelperOrSummary(d)) score += 40;
    if (d.workbookTableRole === "primary" || !d.workbookTableRole) score += 10;
    if (!/\b(reference|backup|copy|raw|dup|archive)\b/i.test(labelOf(d))) score += 8;
    score -= (d.workbookSheetIndex ?? 99) * 0.01;
    return score;
  };

  for (let i = 0; i < tables.length; i++) {
    for (let j = i + 1; j < tables.length; j++) {
      const a = tables[i];
      const b = tables[j];
      if (isHelperOrSummary(a) || isHelperOrSummary(b)) continue;
      const overlap = columnOverlapRatio(sigs.get(a.id)!, sigs.get(b.id)!);
      if (overlap < 0.85) continue;

      const minRows = Math.min(a.rowCount, b.rowCount);
      const maxRows = Math.max(1, Math.max(a.rowCount, b.rowCount));
      const sizeRatio = minRows / maxRows;
      const copyHint = /\b(reference|backup|copy|raw|dup|archive)\b/i.test(`${labelOf(a)} ${labelOf(b)}`);

      if (sizeRatio >= 0.9 && copyHint && overlap === 1) {
        const [keep, drop] = priorityScore(a) >= priorityScore(b) ? [a, b] : [b, a];
        if (!duplicateIds.has(drop.id)) {
          duplicateIds.add(drop.id);
          classifications.push({
            dataset: drop,
            label: labelOf(drop),
            version: versionOf(drop),
            role: "duplicate",
            duplicateOf: labelOf(keep),
            reason: `Possible copy based on its name, columns and structure of "${labelOf(keep)}"; excluded to prevent double counting.`,
          });
        }
      } else {
        appendCandidates.push(`${labelOf(a)} + ${labelOf(b)}`);
      }
    }
  }

  for (const ds of tables) {
    if (duplicateIds.has(ds.id)) continue;
    const lbl = labelOf(ds);
    const ver = versionOf(ds);
    if (isHelperOrSummary(ds)) {
      classifications.push({
        dataset: ds,
        label: lbl,
        version: ver,
        role: "excluded_helper",
        reason: "Helper, summary, or note region kept separate from dashboard aggregations.",
      });
    } else if (linkedLookupIds.has(ds.id) && !linkedFactIds.has(ds.id)) {
      classifications.push({
        dataset: ds,
        label: lbl,
        version: ver,
        role: "lookup",
        reason: "Linked lookup/dimension table validated by key relationship.",
      });
    } else if (ds.workbookTableRole === "reference") {
      classifications.push({
        dataset: ds,
        label: lbl,
        version: ver,
        role: "reference",
        reason: "Reference table kept separate unless explicitly linked.",
      });
    } else if (linkedFactIds.has(ds.id) || ds.workbookTableRole === "primary") {
      classifications.push({
        dataset: ds,
        label: lbl,
        version: ver,
        role: "primary",
        reason: "Primary transactional/analytical worksheet.",
      });
    } else {
      classifications.push({
        dataset: ds,
        label: lbl,
        version: ver,
        role: "independent",
        reason: "Independent dataset with distinct metrics and scope.",
      });
    }
  }

  const usableTables = tables.filter(
    t => !duplicateIds.has(t.id) && !isHelperOrSummary(t),
  );
  return {
    classifications,
    usableTables: usableTables.length ? usableTables : tables,
    appendCandidates,
  };
}
