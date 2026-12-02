import Link from "next/link";
import { Brand } from "./brand";
import { Icon, type IconName } from "./icon";
import { SiteThemeButton } from "./site-theme";

export function Navbar() {
  return <header className="site-header"><nav className="shell nav" aria-label="Main navigation">
    <Brand /><div className="nav-links"><a href="#features">Features</a><a href="#workflow">How It Works</a><a href="#privacy">Privacy</a></div>
    <div className="nav-actions"><SiteThemeButton /><Link className="button launch" href="/workspace">Launch App</Link></div>
  </nav></header>;
}

const features: { icon: IconName; title: string; description: string }[] = [
  { icon: "clean", title: "Cleaning Studio", description: "Quality scoring, duplicate checks, IQR outlier detection, and branching Parquet version history with undo/redo." },
  { icon: "dashboard", title: "Interactive Dashboards", description: "Drag-and-drop Gridstack canvas with Apache ECharts, global filters, cross-filtering, drill-down, and presentation mode." },
  { icon: "ai", title: "Local AI & SQL Editor", description: "Syntax-highlighted read-only DuckDB SQL plus rule-based assistant and optional WebGPU WebLLM inference." },
  { icon: "calendar", title: "Excel-Grade Preview", description: "Search, column filters, native sorting, column pinning, density controls, and fast paginated DuckDB queries." },
  { icon: "shield", title: "Zero-Exfiltration Privacy", description: "Files stay in OPFS and IndexedDB inside your browser. Zero remote dataset calls, zero tracking." },
  { icon: "lock", title: "Portable Reports & Backups", description: "Export client-side PDF reports, CSV, XLSX, JSON, Parquet, and schema-validated project zip backups." },
];

export function FeatureSection() {
  return <section className="features section" id="features"><div className="shell">
    <h2>Analytics and reporting tools</h2>
    <div className="feature-grid">{features.map(feature => <article className="feature-card" key={feature.title}>
      <span className="icon-tile"><Icon name={feature.icon} /></span><h3>{feature.title}</h3><p>{feature.description}</p>
    </article>)}</div>
  </div></section>;
}

const steps = [
  ["Import", "Drop CSV, Excel, JSON, or Parquet files, select sheets/ranges, and inspect schemas before saving locally."],
  ["Clean", "Review quality scores, fix nulls, duplicates, whitespace, or types, and save non-destructive Parquet versions."],
  ["Analyze", "Explore statistics, correlation heatmaps, custom SQL, interactive dashboards, and local AI questions."],
  ["Export", "Download multi-section PDF reports, formula-safe CSV, streaming XLSX, Parquet, or full project backups."],
];

export function Workflow() {
  return <section className="shell section" id="workflow"><h2>From spreadsheet to report</h2>
    <ol className="steps">{steps.map(([title, description], i) => <li key={title}><h3><span>{i + 1}</span>{title}</h3><p>{description}</p></li>)}</ol>
  </section>;
}
