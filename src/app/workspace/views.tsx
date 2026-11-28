import Link from "next/link";
import { Glyph } from "./glyph";
import { modules, moduleUrl, type ModuleId } from "./modules";

const actions: { id: ModuleId; title: string; detail: string }[] = [
  { id: "data-preview", title: "Data Preview", detail: "Inspect rows and columns" },
  { id: "cleaning-studio", title: "Cleaning Studio", detail: "Prepare your dataset" },
  { id: "dashboard-builder", title: "Dashboard Builder", detail: "Explore the report canvas" },
];

function ReportIllustration() {
  return <div className="ws-art" aria-hidden="true">
    <div className="ws-sheet"><i /><i /><i /><i /></div>
    <div className="ws-mini-report"><b /><div>{[34, 55, 44, 74, 63, 94].map(height => <i key={height} style={{height: height + "%"}} />)}</div></div>
  </div>;
}

export function Overview() {
  return <>
    <h1>Overview</h1>
    <section className="ws-welcome">
      <div><h2>Welcome to Cleanlytics</h2>
        <p>Your local workspace for data analysis and reporting.</p>
        <Link href={moduleUrl("import-data")} className="ws-primary"><Glyph name="import-data" />Import dataset</Link>
      </div><ReportIllustration />
    </section>
    <section className="ws-section"><h2>Quick actions</h2>
      <div className="ws-actions">{actions.map(a => <Link key={a.id} href={moduleUrl(a.id)}>
        <span className="ws-tile"><Glyph name={a.id} /></span><div><strong>{a.title}</strong><p>{a.detail}</p></div><Glyph name="chevron" />
      </Link>)}</div>
    </section>
    <section className="ws-section"><div className="ws-section-head"><h2>Recent projects</h2><Link href={moduleUrl("projects")}>View projects</Link></div>
      <div className="ws-empty"><span className="ws-empty-icon"><Glyph name="projects" /></span><h3>No recent projects</h3><p>Your recent projects will appear here.</p></div>
    </section>
  </>;
}

export function DashboardBuilder() {
  return <><h1>Dashboard Builder</h1><p className="ws-description">Layout preview · Report editing is coming soon.</p>
    <div className="ws-builder">
      <section className="ws-panel ws-canvas"><h2><Glyph name="dashboard-builder" />Report canvas</h2><div className="ws-paper"><Glyph name="dashboard-builder" /><h3>Blank report</h3><p>Page 1</p></div></section>
      <div className="ws-inspector">
        <section className="ws-panel"><h2><Glyph name="data-preview" />Fields</h2><p>No dataset selected.</p></section>
        <section className="ws-panel"><h2><Glyph name="analytics" />Visualizations</h2><p>Chart and table options will appear here.</p></section>
        <section className="ws-panel"><h2><Glyph name="cleaning-studio" />Filters</h2><p>No report filters.</p></section>
      </div>
    </div></>;
}

export function ModulePlaceholder({ module }: { module: typeof modules[number] }) {
  return <><h1>{module.title}</h1><section className="ws-empty ws-placeholder"><span className="ws-tile"><Glyph name={module.id} /></span><h2>Coming soon</h2><p>{module.title} is a placeholder in this workspace preview.</p>
    <Link href="/workspace">Return to overview</Link></section></>;
}
