import Link from "next/link";
import { Brand } from "@/components/ui/brand";
import { Icon, type IconName } from "@/components/ui/icon";
import { SiteThemeButton } from "@/components/landing/site-theme";
import "@/components/landing/landing.css";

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
          <Link className="lp-nav-link-btn" href="/files">My Files</Link>
          <SiteThemeButton />
          <Link className="lp-nav-cta" href="/upload">Upload file</Link>
        </div>
      </nav>
    </header>
  );
}

const inputFormats = ["Excel (.xlsx)", "Multi-sheet workbooks", "CSV (.csv)", "UTF-8 & Windows-1252 CSV"];
const outputFormats = ["Cleaned Excel (.xlsx)", "Formula-safe CSV (.csv)", "Dashboard PDF & PNG", "Browser Backup"];

export function FormatCompatibilityBand() {
  return (
    <section className="lp-formats" id="formats" aria-label="Supported import and export formats">
      <div className="lp-shell lp-formats-grid">
        <div className="lp-format-group">
          <h2>Upload formats</h2>
          <div className="lp-format-tags">
            {inputFormats.map(item => <span key={item}>{item}</span>)}
          </div>
        </div>
        <div className="lp-format-group">
          <h2>Download formats</h2>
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
    title: "Review and clean messy spreadsheets",
    summary: "Find blank rows, offset headers, duplicate records, mixed dates, and inconsistent labels with clear before-and-after examples. Nothing risky changes without your confirmation.",
    points: ["Duplicate checks", "Header & type detection", "Safe undo & original copy"],
  },
  {
    icon: "dashboard",
    title: "Automatic KPIs and interactive charts",
    summary: "Go straight from cleaned columns or connected sheets to clear totals, trends over time, top categories, plain-language insights, and date filters.",
    points: ["Automatic KPIs", "Interactive charts", "PDF & PNG downloads"],
  },
];

const secondaryCapabilities: { icon: IconName; title: string; summary: string }[] = [
  {
    icon: "calendar",
    title: "Full-width spreadsheet preview",
    summary: "Search, sort, filter, edit individual cells, highlight changes, and compare Original vs Cleaned side by side.",
  },
  {
    icon: "shield",
    title: "Multi-sheet workbooks",
    summary: "Keep related sheets grouped under one workbook file, inspect separate tables cleanly, and confirm links before combining data.",
  },
  {
    icon: "lock",
    title: "Auto-saved in My Files",
    summary: "Close your browser anytime and pick up unfinished cleanups, cleaned spreadsheets, or saved dashboards later.",
  },
  {
    icon: "dashboard",
    title: "Ready-to-share exports",
    summary: "Download cleaned Excel workbooks, formula-safe CSV files, or presentation-ready dashboard PDFs and PNG images locally.",
  },
];

export function FeatureSection() {
  return (
    <section className="lp-shell lp-section" id="capabilities">
      <div className="lp-section-head">
        <h2>Four simple steps from messy spreadsheet to clear answers</h2>
        <p>Built for real-world Excel workbooks and CSV exports — without complex menus, formulas, or database setup.</p>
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
    title: "Upload",
    description: "Drop an Excel workbook or CSV file. Multi-sheet tabs, messy headers, and summary rows are detected automatically.",
    artifact: ".xlsx & .csv",
  },
  {
    title: "Clean",
    description: "Review plain-language issues with before-and-after examples. Approve duplicates, missing values, or merges step by step.",
    artifact: "Confirmed fixes",
  },
  {
    title: "Preview",
    description: "Inspect and fine-tune your cleaned spreadsheet in a full-width Excel-style grid with search, filters, edits, and comparison.",
    artifact: "Cleaned sheet",
  },
  {
    title: "Dashboard",
    description: "Explore calculated totals, trends, breakdowns, and clear findings, filter interactively, and download PDF or Excel files.",
    artifact: "Charts & exports",
  },
];

export function Workflow() {
  return (
    <section className="lp-workflow-band lp-section" id="workflow">
      <div className="lp-shell">
        <div className="lp-section-head">
          <h2>Upload, clean, preview, dashboard</h2>
          <p>Move forward step by step or step back anytime without losing your progress. Your original spreadsheet always stays intact.</p>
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
