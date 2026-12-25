"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Dataset } from "@/lib/storage/catalog";
import { useDatasets } from "@/providers/dataset-provider";
import { Glyph } from "./glyph";

export function shortDatasetLabel(data: Dataset): string {
  return data.workbookTableName
    ?? data.sheet
    ?? data.name.replace(/^.+\s·\s/, "");
}

function useWorkbookSiblings(data: Dataset) {
  const { datasets } = useDatasets();
  const rootId = data.rootOriginalId ?? data.id;
  const root = datasets.find(d => d.id === rootId) ?? data;
  const workbookKey = root.workbookName && root.fingerprint
    ? `${root.workbookName}::${root.fingerprint}`
    : undefined;

  const siblings = useMemo(() => {
    const matches = workbookKey
      ? datasets.filter(d => !d.parentId && `${d.workbookName ?? ""}::${d.fingerprint ?? ""}` === workbookKey)
      : [root];
    return matches.sort((a, b) => (a.workbookSheetIndex ?? 999) - (b.workbookSheetIndex ?? 999) || a.name.localeCompare(b.name));
  }, [datasets, root, workbookKey]);

  return { datasets, rootId, root, siblings };
}

export function WorkbookTabs({ data }: { data: Dataset }) {
  const { select } = useDatasets();
  const { datasets, rootId, root, siblings } = useWorkbookSiblings(data);

  if (siblings.length <= 1) return null;

  return (
    <nav className="bn-wb-tabs" aria-label="Workbook tables">
      <span className="bn-wb-name" title={root.workbookName}>
        <Glyph name="database" />
        <span>{root.workbookName}</span>
      </span>
      <div className="bn-wb-strip" role="tablist" onKeyDown={event => {
        const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]'));
        const index = tabs.indexOf(event.target as HTMLButtonElement);
        const positions: Record<string, number> = { Home: 0, End: tabs.length - 1, ArrowRight: index + 1, ArrowLeft: index - 1 };
        if (Object.hasOwn(positions, event.key)) {
          event.preventDefault();
          tabs[(positions[event.key] + tabs.length) % tabs.length]?.focus();
        }
      }}>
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
              tabIndex={isCurrent ? 0 : -1}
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

export function WorkbookBottomTabs({
  data,
  preferOriginal = false,
  issueCounts,
  onSelectSheet,
}: {
  data: Dataset;
  preferOriginal?: boolean;
  issueCounts?: Record<string, number>;
  onSelectSheet?: (targetDatasetId: string) => void;
}) {
  const { select } = useDatasets();
  const { datasets, rootId, siblings } = useWorkbookSiblings(data);
  const stripRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    stripRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [rootId]);
  useEffect(() => {
    if (!menuOpen) return;
    const menu = menuRef.current;
    menu?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const outside = (event: Event) => {
      if (!menu?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [menuOpen]);

  const pickTarget = (rootSheet: Dataset) => {
    if (preferOriginal) return rootSheet;
    const versions = datasets
      .filter(d => d.id === rootSheet.id || d.rootOriginalId === rootSheet.id || d.parentId === rootSheet.id)
      .sort((a, b) => (b.step?.at ?? 0) - (a.step?.at ?? 0));
    return versions[0] ?? rootSheet;
  };

  const activateSheet = (target: Dataset) => {
    setMenuOpen(false);
    if (onSelectSheet) onSelectSheet(target.id);
    else void select(target.id);
  };

  const scrollTabs = (dir: -1 | 1) => {
    stripRef.current?.scrollBy({ left: dir * 220, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };

  return (
    <div className="wb-bottom-bar" role="region" aria-label="Worksheet navigation">
      {siblings.length > 3 && (
        <div className="wb-sheet-menu-wrap" ref={menuRef} onKeyDown={event => {
          if (event.key === "Escape") {
            setMenuOpen(false);
            menuRef.current?.querySelector("button")?.focus();
          }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'));
            const index = items.indexOf(event.target as HTMLButtonElement);
            items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
          }
        }}>
          <button
            type="button"
            className="wb-sheet-menu-btn"
            aria-expanded={menuOpen}
            aria-label="Open worksheet list"
            onClick={() => setMenuOpen(o => !o)}
          >
            <Glyph name="menu" />
            <span>{siblings.length} sheets</span>
          </button>
          {menuOpen && (
            <div className="wb-sheet-popover" role="menu">
              {siblings.map(item => {
                const target = pickTarget(item);
                const isCurrent = item.id === rootId || item.id === data.id;
                const issues = issueCounts?.[item.id] ?? issueCounts?.[target.id] ?? 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isCurrent}
                    className={isCurrent ? "wb-sheet-pop-item wb-sheet-pop-item-active" : "wb-sheet-pop-item"}
                    onClick={() => { if (!isCurrent) activateSheet(target); else setMenuOpen(false); }}
                  >
                    <span>{shortDatasetLabel(item)}</span>
                    <span className="wb-sheet-pop-meta">
                      {issues > 0 && <em className="wb-tab-issue">{issues}</em>}
                      <small>{target.rowCount.toLocaleString()}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {siblings.length > 5 && (
        <button type="button" className="wb-tab-scroll" aria-label="Scroll tabs left" onClick={() => scrollTabs(-1)}>
          <Glyph name="chevron" />
        </button>
      )}

      <div ref={stripRef} className="wb-tab-strip" role="tablist" aria-label="Workbook sheets" onKeyDown={event => {
        const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]'));
        const index = tabs.indexOf(event.target as HTMLButtonElement);
        const positions: Record<string, number> = { Home: 0, End: tabs.length - 1, ArrowRight: index + 1, ArrowLeft: index - 1 };
        if (Object.hasOwn(positions, event.key)) {
          event.preventDefault();
          tabs[(positions[event.key] + tabs.length) % tabs.length]?.focus();
        }
      }}>
        {siblings.map(item => {
          const target = pickTarget(item);
          const isCurrent = item.id === rootId || item.id === data.id;
          const shown = isCurrent ? data : target;
          const isCleaned = !preferOriginal && Boolean(shown.parentId);
          const issues = issueCounts?.[item.id] ?? issueCounts?.[target.id] ?? 0;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              tabIndex={isCurrent ? 0 : -1}
              aria-selected={isCurrent}
              className={isCurrent ? "wb-tab wb-tab-active" : "wb-tab"}
              title={item.workbookRange ? `${shortDatasetLabel(item)} (${item.workbookRange})` : shortDatasetLabel(item)}
              onClick={() => { if (!isCurrent) activateSheet(target); }}
            >
              <span className="wb-tab-label">{shortDatasetLabel(item)}</span>
              {isCleaned && <span className="wb-tab-status" title="Cleaned sheet">Cleaned</span>}
              {issues > 0 && (
                <span className="wb-tab-issue" title={`${issues} quality issue${issues === 1 ? "" : "s"}`}>
                  {issues}
                </span>
              )}
              <small className="wb-tab-count">{shown.rowCount.toLocaleString()}</small>
            </button>
          );
        })}
      </div>

      {siblings.length > 5 && (
        <button type="button" className="wb-tab-scroll" aria-label="Scroll tabs right" onClick={() => scrollTabs(1)}>
          <Glyph name="chevron" />
        </button>
      )}
    </div>
  );
}
