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
          <Link className="lp-nav-cta" href="/sources">Choose source</Link>
        </div>
      </nav>
    </header>
  );
}

export function FormatCompatibilityBand() {
  return (
    <section className="lp-formats" id="formats" aria-label="Supported import and export formats">
      <div className="lp-shell lp-formats-grid">
        <div className="lp-format-group">
          <h2>Open</h2>
          <p>Excel (.xlsx), including multiple sheets</p>
        </div>
        <div className="lp-format-group">
          <h2>Download</h2>
          <p>Excel, formula-safe CSV, PDF reports and PNG charts</p>
        </div>
        <div className="lp-format-group">
          <h2>Coming soon</h2>
          <p>CSV import, Google Sheets and more</p>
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
    summary: "Search, sort, filter, edit cells, highlight changes, and compare Original vs Cleaned workbooks in a full-screen grid.",
  },
  {
    icon: "shield",
    title: "Multi-sheet workbooks",
    summary: "Keep related sheets grouped under one workbook file, inspect separate tables cleanly, and verify relationships before charting.",
  },
  {
    icon: "lock",
    title: "Auto-saved in My Files",
    summary: "Close your browser anytime and pick up saved workbooks, cleanups, or dashboards later.",
  },
  {
    icon: "dashboard",
    title: "Executive PDF reports",
    summary: "Download cleaned Excel workbooks, paginated PDF reports, and presentation-ready PNG charts locally.",
  },
];

export function FeatureSection() {
  return (
    <section className="lp-shell lp-section" id="capabilities">
      <div className="lp-section-head">
        <h2>See what’s in your workbook</h2>
        <p>Review changes before applying them. Your original stays available for download.</p>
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
  { title: "Upload", description: "Choose an Excel file from your device." },
  { title: "Preview", description: "Check which sheets and tables were found." },
  { title: "Clean", description: "Approve suggested fixes or keep the data as it is." },
  { title: "Dashboard", description: "Compare totals and filter charts by group or date." },
  { title: "Report", description: "Review the findings and download a PDF." },
];

export function Workflow() {
  return (
    <section className="lp-workflow-band lp-section" id="workflow">
      <div className="lp-shell">
        <div className="lp-section-head">
          <h2>From workbook to report</h2>
          <p>Move forward step by step or step back anytime without losing your progress. Your original workbook always stays intact.</p>
        </div>
        <ol className="lp-journey">
          {workflowStages.map((stage, idx) => (
            <li className="lp-step" key={stage.title}>
              <span className="lp-step-marker" aria-hidden="true">{idx + 1}</span>
              <h3>{stage.title}</h3>
              <p>{stage.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
