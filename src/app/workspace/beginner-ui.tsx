"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { Dataset } from "@/lib/data/catalog";
import { beginnerUrl, type BeginnerPage } from "./beginner-pages";
import { useDatasets } from "./datasets";
import { Glyph } from "./glyph";
import { LoadingState } from "./workspace-state";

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
    ? datasets.filter(d => !d.parentId && `${d.workbookName ?? ""}::${d.fingerprint ?? ""}` === workbookKey)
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
          const isCurrent = item.id === rootId || item.id === data.id;
          const activeVersion = isCurrent ? data : item;
          const label = shortDatasetLabel(item) + (activeVersion.parentId ? " (Cleaned)" : "");
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              className={isCurrent ? "bn-wb-tab bn-wb-tab-active" : "bn-wb-tab"}
              title={item.workbookRange ? `${item.name} (${item.workbookRange})` : item.name}
              onClick={() => { if (!isCurrent) void select(item.id); }}
            >
              <span>{label}</span>
              <small>{activeVersion.rowCount.toLocaleString()}</small>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

const STAGES: { id: string; label: string; pages: BeginnerPage[] }[] = [
  { id: "upload", label: "Upload", pages: ["upload"] },
  { id: "understand", label: "Inspect", pages: ["data", "insights"] },
  { id: "prepare", label: "Clean", pages: ["fix"] },
  { id: "build", label: "Analyze", pages: ["dashboards", "questions"] },
  { id: "share", label: "Export", pages: ["reports"] },
];

export function BeginnerStageTrack({ page }: { page: BeginnerPage }) {
  const activeIdx = STAGES.findIndex(s => s.pages.includes(page));
  if (activeIdx < 0) return null;
  return (
    <ol className="bn-stages" aria-label="Workflow steps">
      {STAGES.map((stage, idx) => (
        <li key={stage.id} className={idx === activeIdx ? "bn-stage bn-stage-active" : idx < activeIdx ? "bn-stage bn-stage-done" : "bn-stage"}>
          <Link href={beginnerUrl(stage.pages[0])}>{stage.label}</Link>
        </li>
      ))}
    </ol>
  );
}

export function BeginnerHeader({ title, description, stage, data, children }: {
  title: string; description: string; stage?: BeginnerPage; data?: Dataset; children?: ReactNode;
}) {
  return <>
    {stage && <BeginnerStageTrack page={stage} />}
    <header className="bn-header">
      <div><h1>{title}</h1><p>{description}</p></div>
      {children && <div className="bn-actions">{children}</div>}
    </header>
    {data && <WorkbookTabs data={data} />}
  </>;
}

export function BeginnerLink({ to, children, primary }: { to: BeginnerPage; children: ReactNode; primary?: boolean }) {
  return <Link className={primary ? "ws-primary" : "ws-tool"} href={beginnerUrl(to)}>{children}</Link>;
}

export function BeginnerEmpty({ title, description }: { title: string; description: string }) {
  return <section className="bn-empty bn-panel">
    <span className="ws-empty-icon"><Glyph name="database" /></span>
    <div><h2>{title}</h2><p>{description}</p></div>
    <BeginnerLink to="upload" primary>Upload your data</BeginnerLink>
  </section>;
}

export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export function useBeginnerResource<Input, Output>(input: Input, load: (input: Input) => Promise<Output>) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ input: Input; attempt: number; data?: Output; error?: string }>();
  useEffect(() => {
    let live = true;
    void load(input).then(data => {
      if (live) setState({ input, attempt, data });
    }, error => {
      if (live) setState({ input, attempt, error: errorText(error) });
    });
    return () => { live = false; };
  }, [input, load, attempt]);
  return {
    ...(state?.input === input && state?.attempt === attempt ? state : undefined),
    retry: () => setAttempt(count => count + 1),
  };
}

export function BeginnerPending({ error, retry, busy }: { error?: string; retry: () => void; busy: string }) {
  return error
    ? <div className="bn-panel bn-stack"><p role="alert">{error}</p><div><button className="ws-tool" onClick={retry}>Try again</button></div></div>
    : <LoadingState>{busy}</LoadingState>;
}
