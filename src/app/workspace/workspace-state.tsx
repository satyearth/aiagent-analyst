import Link from "next/link";
import type { ReactNode } from "react";
import { Glyph } from "./glyph";
import type { ModuleId } from "./modules";

const importHeadings: Partial<Record<ModuleId, string>> = {
  "data-preview": "Preview your first dataset",
  "data-profiling": "Profile a dataset",
  "cleaning-studio": "Review data quality",
  "transform-data": "Start a transformation",
  "data-model": "Connect your tables",
  analytics: "Explore your data",
  "sql-editor": "Query a local table",
  "data-visualization": "Build your first chart",
  "dashboard-builder": "Create a dashboard",
  "smart-assistant": "Ask about your data",
  reports: "Create a report",
};

export function ImportState({ module, message, action = "Import dataset", children }: { module: ModuleId; message: string; action?: string; children?: ReactNode }) {
  const heading = importHeadings[module] ?? "Add a dataset";
  return <section className="ws-panel ws-onboarding" aria-label={heading}>
    <span className="ws-empty-icon"><Glyph name={module} /></span>
    <div className="ws-onboarding-copy"><h2>{heading}</h2><p>{message}</p></div>
    <div className="ws-bar-group"><Link href="/workspace/import-data" className="ws-primary">{action}</Link>{children}</div>
  </section>;
}

export function LoadingState({ children }: { children: string }) {
  return <div className="ws-opening" role="status"><span>{children}</span><i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" /></div>;
}
