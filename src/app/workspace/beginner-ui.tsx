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

export type FlowStage = "upload" | "understand" | "review" | "results";

const FLOW_STAGES: { id: FlowStage; label: string }[] = [
  { id: "upload", label: "1. Upload" },
  { id: "understand", label: "2. Understand" },
  { id: "review", label: "3. Review" },
  { id: "results", label: "4. Results" },
];

export function BeginnerStageTrack({ stage }: { stage?: FlowStage }) {
  if (!stage) return null;
  const activeIdx = FLOW_STAGES.findIndex(s => s.id === stage);
  return (
    <ol className="bn-stages" aria-label="Analysis steps">
      {FLOW_STAGES.map((item, idx) => (
        <li
          key={item.id}
          aria-current={idx === activeIdx ? "step" : undefined}
          className={idx === activeIdx ? "bn-stage bn-stage-active" : idx < activeIdx ? "bn-stage bn-stage-done" : "bn-stage"}
        >
          <span>{item.label}</span>
        </li>
      ))}
    </ol>
  );
}

export function BeginnerHeader({ title, description, stage, data, children }: {
  title: string; description: string; stage?: FlowStage; data?: Dataset; children?: ReactNode;
}) {
  return <>
    {stage && <BeginnerStageTrack stage={stage} />}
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
    <BeginnerLink to="upload" primary>New Analysis</BeginnerLink>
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
