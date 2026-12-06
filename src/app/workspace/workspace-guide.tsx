import Link from "next/link";
import { moduleUrl, type ModuleId } from "./modules";

export const journey = [
  { id: "import-data", label: "Import", detail: "Choose a file or practice with a sample." },
  { id: "data-profiling", label: "Understand", detail: "Check what’s in your data and spot problems." },
  { id: "cleaning-studio", label: "Clean", detail: "Review suggested changes before saving a new version.", optional: true },
  { id: "transform-data", label: "Transform", detail: "Reshape columns or combine tables.", optional: true },
  { id: "analytics", label: "Analyze", detail: "Compare groups, find trends, and answer questions." },
  { id: "data-visualization", label: "Visualize", detail: "Choose a chart that helps explain your findings." },
  { id: "dashboard-builder", label: "Dashboard", detail: "Bring related charts and metrics together." },
  { id: "reports", label: "Export", detail: "Build a report and save it to your device." },
] as const satisfies ReadonlyArray<{ id: ModuleId; label: string; detail: string; optional?: boolean }>;

const nextSteps: Partial<Record<ModuleId, { next: ModuleId; action: string; skip?: boolean }>> = {
  "import-data": { next: "data-preview", action: "Review your rows" },
  "data-preview": { next: "data-profiling", action: "Check data quality" },
  "data-profiling": { next: "cleaning-studio", action: "Review cleaning options", skip: true },
  "cleaning-studio": { next: "transform-data", action: "Try a transformation", skip: true },
  "transform-data": { next: "analytics", action: "Analyze results" },
  "data-model": { next: "analytics", action: "Analyze connected tables" },
  analytics: { next: "data-visualization", action: "Build a chart" },
  "sql-editor": { next: "data-visualization", action: "Explore chart types" },
  "data-visualization": { next: "dashboard-builder", action: "Build a dashboard" },
  "dashboard-builder": { next: "reports", action: "Create a report" },
  "smart-assistant": { next: "analytics", action: "Explore results in Analytics" },
};

export function WorkspaceGuide({ module }: { module: ModuleId }) {
  const step = nextSteps[module];
  if (!step) return null;
  return <nav className="ws-guide ws-no-print" aria-label="Suggested next step">
    <span>Next step</span>
    <Link href={moduleUrl(step.next)}>{step.action}</Link>
    {step.skip && <Link className="ws-guide-skip" href={moduleUrl("analytics")}>Skip to analysis</Link>}
  </nav>;
}
