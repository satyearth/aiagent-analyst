import { Projects } from "./projects";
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
      <Projects recent />
    </section>
  </>;
}

export function ModulePlaceholder({ module }: { module: typeof modules[number] }) {
  return <><h1>{module.title}</h1><section className="ws-empty ws-placeholder"><span className="ws-tile"><Glyph name={module.id} /></span><h2>Coming soon</h2><p>{module.title} is a placeholder in this workspace preview.</p>
    <Link href="/workspace">Return to overview</Link></section></>;
}
