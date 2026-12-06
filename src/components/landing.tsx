import Link from "next/link";
import { Brand } from "./brand";
import { Icon, type IconName } from "./icon";
import { SiteThemeButton } from "./site-theme";
import "./landing.css";

export function Navbar() {
  return (
    <header className="lp-header">
      <nav className="lp-shell lp-nav" aria-label="Main navigation">
        <Brand />
        <div className="lp-nav-links">
          <a href="#capabilities">Capabilities</a>
          <a href="#workflow">Workflow</a>
          <a href="#formats">Formats</a>
          <a href="#privacy">Privacy</a>
        </div>
        <div className="lp-nav-actions">
          <SiteThemeButton />
          <Link className="lp-nav-cta" href="/workspace">Launch App</Link>
        </div>
      </nav>
    </header>
  );
}

const inputFormats = ["CSV", "TSV / TXT", "Excel (.xlsx)", "ODS", "JSON / JSONL", "Parquet", "XML", "PDF Tables", "ZIP"];
const outputFormats = ["Multi-page PDF", "Multi-sheet XLSX", "Parquet", "Formula-safe CSV", "Portable .zip Backups"];

export function FormatCompatibilityBand() {
  return (
    <section className="lp-formats" id="formats" aria-label="Supported import and export formats">
      <div className="lp-shell lp-formats-grid">
        <div className="lp-format-group">
          <h2>Local ingest without cloud connectors</h2>
          <div className="lp-format-tags">
            {inputFormats.map(item => <span key={item}>{item}</span>)}
          </div>
        </div>
        <div className="lp-format-group">
          <h2>Client-side reporting and portability</h2>
          <div className="lp-format-tags">
            {outputFormats.map(item => <span key={item}>{item}</span>)}
          </div>
        </div>
      </div>
    </section>
  );
}

const spotlightCapabilities: { icon: IconName; title: string; summary: string; points: string[] }[] = [
  {
    icon: "clean",
    title: "Automated profiling and non-destructive cleaning",
    summary: "Audit missing cells, exact and fuzzy duplicates, whitespace, mixed types, and IQR outliers locally. Save clean snapshots as Parquet versions with full undo history.",
    points: ["Quality scoring", "Transform pipelines", "Branching Parquet history"],
  },
  {
    icon: "dashboard",
    title: "SQL Studio, 24 charts, and multi-page dashboards",
    summary: "Run read-only DuckDB SQL with schema autocomplete, explore statistics and forecasts, or build cross-filtered Gridstack layouts across desktop and mobile.",
    points: ["DuckDB SQL workbench", "24 ECharts visualizations", "Cross-filter & drill-down"],
  },
];

const secondaryCapabilities: { icon: IconName; title: string; summary: string }[] = [
  {
    icon: "calendar",
    title: "Spreadsheet Grid",
    summary: "Filter columns, sort values, pin headers, and stage cell edits safely before committing.",
  },
  {
    icon: "ai",
    title: "Local Assistant",
    summary: "Ask questions in plain English using offline rule-based SQL or optional WebGPU models.",
  },
  {
    icon: "lock",
    title: "Signed-Off Reports",
    summary: "Assemble multi-page briefings with KPIs, tables, and charts exported directly to PDF.",
  },
  {
    icon: "shield",
    title: "Project Backups",
    summary: "Package datasets, models, dashboards, and reports into schema-checked local ZIP archives.",
  },
];

export function FeatureSection() {
  return (
    <section className="lp-shell lp-section" id="capabilities">
      <div className="lp-section-head">
        <h2>An entire local BI workspace inside one browser tab.</h2>
        <p>Every cleaning step, relational model, query, and dashboard executes directly on your hardware without remote databases or usage quotas.</p>
      </div>

      <div className="lp-cap-lead">
        {spotlightCapabilities.map(item => (
          <article className="lp-cap-spot" key={item.title}>
            <div className="lp-cap-head">
              <Icon name={item.icon} />
              <h3>{item.title}</h3>
            </div>
            <p>{item.summary}</p>
            <div className="lp-cap-specs">
              {item.points.map(point => <span key={point}>{point}</span>)}
            </div>
          </article>
        ))}
      </div>

      <div className="lp-cap-rows">
        {secondaryCapabilities.map(item => (
          <article className="lp-cap-row" key={item.title}>
            <h3><Icon name={item.icon} />{item.title}</h3>
            <p>{item.summary}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

const workflowStages = [
  {
    title: "Import",
    description: "Drop files or paste tabular text, map sheets cleanly, and detect types inside the browser.",
    artifact: "OPFS / IndexedDB",
  },
  {
    title: "Clean",
    description: "Review quality scores, fix nulls or duplicates, and save non-destructive Parquet versions.",
    artifact: "Parquet snapshots",
  },
  {
    title: "Analyze",
    description: "Run read-only DuckDB SQL, test correlations and forecasts, and compose 24 chart types.",
    artifact: "SQL + ECharts",
  },
  {
    title: "Share",
    description: "Compile multi-page PDF reports, multi-sheet workbooks, or portable .zip project backups.",
    artifact: "PDF / XLSX / ZIP",
  },
];

export function Workflow() {
  return (
    <section className="lp-workflow-band lp-section" id="workflow">
      <div className="lp-shell">
        <div className="lp-section-head">
          <h2>From raw file to finished report</h2>
          <p>Four connected stages keep original files intact while turning messy exports into auditable insights.</p>
        </div>
        <ol className="lp-journey">
          {workflowStages.map((stage, idx) => (
            <li className="lp-step" key={stage.title}>
              <span className="lp-step-marker" aria-hidden="true">{idx + 1}</span>
              <h3>{stage.title}</h3>
              <p>{stage.description}</p>
              <span className="lp-step-out">{stage.artifact}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
