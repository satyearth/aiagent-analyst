import Link from "next/link";
import { Brand } from "@/components/ui/brand";
import { DashboardPreview } from "@/components/landing/dashboard-preview";
import { Icon } from "@/components/ui/icon";
import { FeatureSection, FormatCompatibilityBand, Navbar, Workflow } from "@/components/landing/landing";
import { SiteTheme } from "@/components/landing/site-theme";

const guarantees = [
  ["Processing", "Your browser reads the workbook and calculates the results."],
  ["Storage", "My Files saves work in this browser. Download a backup before clearing site data."],
  ["Access", "No account or API key required."],
  ["Downloads", "Save reports, charts or spreadsheet values. Download the original to keep formulas and formatting."],
];

export default function Home() {
  return (
    <SiteTheme>
      <a className="skip" href="#main">Skip to content</a>
      <Navbar />
      <main id="main" tabIndex={-1}>
        <section className="lp-shell lp-hero">
          <div className="lp-hero-copy">
            <h1>Make sense of your data.</h1>
            <p className="lp-hero-lead">
              Check your Excel workbook, explore interactive charts and share a PDF report. Your data stays in your browser.
            </p>
            <div className="lp-hero-actions">
              <Link className="lp-cta-primary" href="/upload">Start Excel analysis</Link>
              <Link className="lp-cta-link" href="/files">Open My Files</Link>
            </div>
            <div className="lp-hero-proof" aria-label="Core privacy guarantees">
              <span><Icon name="shield" />Zero cloud uploads</span>
              <span><Icon name="lock" />No account required</span>
            </div>
          </div>
          <DashboardPreview />
        </section>

        <FormatCompatibilityBand />
        <FeatureSection />
        <Workflow />

        <section className="lp-shell lp-privacy-wrap" id="privacy" aria-label="Privacy architecture">
          <div className="lp-privacy">
            <div className="lp-privacy-copy">
              <div className="lp-privacy-title">
                <Icon name="lock" />
                <h2>Your spreadsheets never leave this device.</h2>
              </div>
              <p>
                Reading, cleaning checks, editing, chart calculations, and downloads all run in your browser. Your saved files stay on this device.
              </p>
            </div>
            <dl className="lp-privacy-ledger">
              {guarantees.map(([label, detail]) => (
                <div className="lp-ledger-row" key={label}>
                  <dt>{label}</dt>
                  <dd>{detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-shell">
          <div className="lp-footer-grid">
            <div className="lp-footer-brand">
              <Brand />
              <p>Upload, preview, clean, and turn Excel workbooks into clear dashboards and PDF reports locally.</p>
            </div>
            <div className="lp-footer-col">
              <h3>Workflow</h3>
              <ul>
                <li><Link href="/sources">Choose Source</Link></li>
                <li><Link href="/upload">Upload Excel</Link></li>
                <li><Link href="/preview">Original Workbook</Link></li>
                <li><Link href="/clean">Smart Cleaning</Link></li>
                <li><Link href="/dashboard">Dashboard</Link></li>
                <li><Link href="/report">PDF Report</Link></li>
              </ul>
            </div>
            <div className="lp-footer-col">
              <h3>Library</h3>
              <ul>
                <li><Link href="/files">My Files</Link></li>
                <li><Link href="/settings">Settings</Link></li>
              </ul>
            </div>
            <div className="lp-footer-col">
              <h3>Trust</h3>
              <ul>
                <li><a href="#formats">Supported Formats</a></li>
                <li><a href="#privacy">Privacy</a></li>
              </ul>
            </div>
          </div>
          <div className="lp-footer-bottom">
            <span>Excel analysis runs in your browser</span>
            <Link href="/upload">Start Excel analysis</Link>
          </div>
        </div>
      </footer>
    </SiteTheme>
  );
}
