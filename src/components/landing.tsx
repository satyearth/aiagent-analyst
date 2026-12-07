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
          <Link className="lp-nav-cta" href="/workspace">Open workspace</Link>
        </div>
      </nav>
    </header>
  );
}

const inputFormats = ["CSV", "TSV / TXT", "Excel (.xlsx)", "ODS", "JSON / JSONL", "Parquet", "XML", "PDF Tables", "ZIP"];
const outputFormats = ["Multi-page PDF", "Multi-sheet XLSX", "Parquet", "Formula-safe CSV", "ZIP backups"];

export function FormatCompatibilityBand() {
  return (
    <section className="lp-formats" id="formats" aria-label="Supported import and export formats">
      <div className="lp-shell lp-formats-grid">
        <div className="lp-format-group">
          <h2>Import formats</h2>
          <div className="lp-format-tags">
            {inputFormats.map(item => <span key={item}>{item}</span>)}
          </div>
        </div>
        <div className="lp-format-group">
          <h2>Export formats</h2>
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
    title: "Check and clean your data",
    summary: "Find missing cells, duplicate records, mixed data types, and unusual values. Save a cleaned version as Parquet and keep the original in your history.",
    points: ["Quality scores", "Transformation recipes", "Version history"],
  },
  {
    icon: "dashboard",
    title: "Query, chart, and build dashboards",
    summary: "Run read-only SQL with column suggestions, explore statistics and forecasts, or build dashboards with filters that work across charts.",
    points: ["SQL Studio", "24 chart types", "Cross-filtering and drill-down"],
  },
];

const secondaryCapabilities: { icon: IconName; title: string; summary: string }[] = [
  {
    icon: "calendar",
    title: "Spreadsheet grid",
    summary: "Filter columns, sort values, pin headers, and stage cell edits safely before committing.",
  },
  {
    icon: "ai",
    title: "Local assistant",
    summary: "Ask questions in plain English using the built-in assistant or an optional WebGPU model.",
  },
  {
    icon: "lock",
    title: "Reports",
    summary: "Bring key numbers, tables, and charts into a report you can export to PDF.",
  },
  {
    icon: "shield",
    title: "Project backups",
    summary: "Keep datasets, models, dashboards, and reports together in a local ZIP backup.",
  },
];

export function FeatureSection() {
  return (
    <section className="lp-shell lp-section" id="capabilities">
      <div className="lp-section-head">
        <h2>A complete analytics workspace in your browser</h2>
        <p>Check the quality of a spreadsheet, link tables, run queries, and share the results from the same workspace.</p>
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
    description: "Drop a file or paste a table. Preview the rows and check the detected column types.",
    artifact: "Local browser storage",
  },
  {
    title: "Clean",
    description: "Find missing values or duplicates, preview fixes, and save a new version.",
    artifact: "Saved Parquet versions",
  },
  {
    title: "Analyze",
    description: "Compare groups, explore trends, or run a read-only SQL query. Turn the results into a chart.",
    artifact: "SQL and charts",
  },
  {
    title: "Share",
    description: "Export a report or workbook, or make a ZIP backup of the whole project.",
    artifact: "PDF / XLSX / ZIP",
  },
];

export function Workflow() {
  return (
    <section className="lp-workflow-band lp-section" id="workflow">
      <div className="lp-shell">
        <div className="lp-section-head">
          <h2>From raw file to finished report</h2>
          <p>Start with a file, decide what needs cleaning, and build a report you can share. Each step keeps the original data available.</p>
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
