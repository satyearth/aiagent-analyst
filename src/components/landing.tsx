import Link from "next/link";
import { Brand } from "./brand";
import { Icon, type IconName } from "./icon";
import { SiteThemeButton } from "./site-theme";

export function Navbar() {
  return (
    <header className="site-header">
      <nav className="shell nav" aria-label="Main navigation">
        <Brand subtitle="Workspace" />
        <div className="nav-links">
          <a href="#features">Features</a>
          <a href="#workflow">How It Works</a>
          <a href="#privacy">Privacy</a>
        </div>
        <div className="nav-actions">
          <SiteThemeButton />
          <Link className="button launch" href="/workspace">Launch App</Link>
        </div>
      </nav>
    </header>
  );
}

const features: { icon: IconName; title: string; description: string }[] = [
  { icon: "clean", title: "Cleaning Studio", description: "Quality scoring, duplicate checks, IQR outlier detection, and branching Parquet version history with undo/redo." },
  { icon: "dashboard", title: "Interactive Dashboards", description: "Drag-and-drop Gridstack canvas with Apache ECharts, global filters, cross-filtering, drill-down, and presentation mode." },
  { icon: "ai", title: "Local AI & SQL Studio", description: "Syntax-highlighted read-only DuckDB SQL plus rule-based assistant and optional WebGPU WebLLM inference." },
  { icon: "calendar", title: "Excel-Grade Preview", description: "Search, column filters, native sorting, column pinning, density controls, and fast paginated DuckDB queries." },
  { icon: "shield", title: "Zero-Exfiltration Privacy", description: "Files stay in OPFS and IndexedDB inside your browser. Zero remote dataset calls, zero tracking." },
  { icon: "lock", title: "Portable Reports & Backups", description: "Export client-side multi-page PDF reports, CSV, multi-sheet XLSX, Parquet, and schema-validated .zip backups." },
];

export function FeatureSection() {
  return (
    <section className="features section" id="features">
      <div className="shell">
        <span className="section-kicker">PLATFORM MODULES</span>
        <h2>Analytics and reporting built for local precision</h2>
        <div className="feature-grid">
          {features.map(feature => (
            <article className="feature-card" key={feature.title}>
              <span className="icon-tile"><Icon name={feature.icon} /></span>
              <div>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

const steps = [
  ["Import", "Drop CSV, Excel, JSON, ODS, XML, or Parquet files, map sheets cleanly, and inspect schemas locally."],
  ["Clean", "Review quality profiles, resolve nulls or duplicates, and save non-destructive Parquet versions."],
  ["Analyze", "Explore statistics, correlation heatmaps, custom SQL, 24 visualization types, and local AI questions."],
  ["Export", "Download multi-page PDF reports, formula-safe CSV, multi-sheet XLSX, Parquet, or .zip backups."],
];

export function Workflow() {
  return (
    <section className="shell section" id="workflow">
      <span className="section-kicker">WORKFLOW</span>
      <h2>From raw spreadsheet to executive briefing</h2>
      <ol className="steps">
        {steps.map(([title, description], i) => (
          <li key={title}>
            <h3><span>0{i + 1}</span>{title}</h3>
            <p>{description}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
