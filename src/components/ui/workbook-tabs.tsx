"use client";

import type { Dataset } from "@/lib/storage/catalog";
import { useDatasets } from "@/providers/dataset-provider";
import { Glyph } from "./glyph";

export function shortDatasetLabel(data: Dataset): string {
  return data.workbookTableName
    ?? data.sheet
    ?? data.name.replace(/^.+\s·\s/, "");
}

export function WorkbookTabs({ data }: { data: Dataset }) {
  const { datasets, select } = useDatasets();
  const rootId = data.rootOriginalId ?? data.id;
  const root = datasets.find(d => d.id === rootId) ?? data;
  const workbookKey = root.workbookName && root.fingerprint
    ? `${root.workbookName}::${root.fingerprint}`
    : undefined;

  const siblings = workbookKey
    ? datasets
        .filter(d => !d.parentId && `${d.workbookName ?? ""}::${d.fingerprint ?? ""}` === workbookKey)
        .sort((a, b) => (a.workbookSheetIndex ?? 999) - (b.workbookSheetIndex ?? 999) || a.name.localeCompare(b.name))
    : [];

  if (siblings.length <= 1) return null;

  return (
    <nav className="bn-wb-tabs" aria-label="Workbook tables">
      <span className="bn-wb-name" title={root.workbookName}>
        <Glyph name="database" />
        <span>{root.workbookName}</span>
      </span>
      <div className="bn-wb-strip" role="tablist">
        {siblings.map(item => {
          const versions = datasets
            .filter(d => d.id === item.id || d.rootOriginalId === item.id || d.parentId === item.id)
            .sort((a, b) => (b.step?.at ?? 0) - (a.step?.at ?? 0));
          const latest = versions[0] ?? item;
          const isCurrent = item.id === rootId || item.id === data.id;
          const shown = isCurrent ? data : latest;
          const label = shortDatasetLabel(item) + (shown.parentId ? " (Cleaned)" : "");
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              className={isCurrent ? "bn-wb-tab bn-wb-tab-active" : "bn-wb-tab"}
              title={item.workbookRange ? `${item.name} (${item.workbookRange})` : item.name}
              onClick={() => { if (!isCurrent) void select(latest.id); }}
            >
              <span>{label}</span>
              <small>{shown.rowCount.toLocaleString()}</small>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
