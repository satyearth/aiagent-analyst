import Link from "next/link";
import { Brand } from "@/components/brand";
import { DashboardPreview } from "@/components/dashboard-preview";
import { Icon } from "@/components/icon";
import { FeatureSection, FormatCompatibilityBand, Navbar, Workflow } from "@/components/landing";
import { SiteTheme } from "@/components/site-theme";

const guarantees = [
  ["Execution", "100% browser-local DuckDB-Wasm Web Worker"],
  ["Persistence", "Browser OPFS storage with IndexedDB fallback"],
  ["Credentials", "Zero accounts, API keys, or remote databases"],
  ["Local AI", "Deterministic SQL fallback; WebGPU opt-in only"],
  ["Exports", "Client-side PDF, XLSX, formula-safe CSV, ZIP"],
];

export default function Home() {
  return (
    <SiteTheme>
      <a className="skip" href="#main">Skip to content</a>
      <Navbar />
      <main id="main">
        <section className="lp-shell lp-hero">
          <div className="lp-hero-copy">
            <h1>Analyze your data, on your own device.</h1>
            <p className="lp-hero-lead">
              Clean messy spreadsheets, write read-only DuckDB SQL, and build interactive dashboards right inside your browser without uploading a single row.
            </p>
            <div className="lp-hero-actions">
              <Link className="lp-cta-primary" href="/workspace">Start Analyzing</Link>
              <Link className="lp-cta-link" href="/workspace/import-data">Import a local file</Link>
            </div>
            <div className="lp-hero-proof" aria-label="Core privacy guarantees">
              <span><Icon name="shield" />Zero cloud uploads</span>
              <span><Icon name="lock" />No API keys required</span>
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
                <h2>Your files never leave this device.</h2>
              </div>
              <p>
                Every import, SQL query, statistical aggregation, chart render, and PDF export runs locally in your browser using DuckDB-Wasm, OPFS, and IndexedDB.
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
              <p>Your Data. Your Device. Your Insights. Privacy-first analytics powered locally by DuckDB-Wasm.</p>
            </div>
            <div className="lp-footer-col">
              <h3>Prepare</h3>
              <ul>
                <li><Link href="/workspace/import-data">Import Data</Link></li>
                <li><Link href="/workspace/data-preview">Data Preview</Link></li>
                <li><Link href="/workspace/data-profiling">Data Profiling</Link></li>
                <li><Link href="/workspace/cleaning-studio">Cleaning Studio</Link></li>
              </ul>
            </div>
            <div className="lp-footer-col">
              <h3>Analyze</h3>
              <ul>
                <li><Link href="/workspace/analytics">Analytics</Link></li>
                <li><Link href="/workspace/sql-editor">SQL Studio</Link></li>
                <li><Link href="/workspace/data-visualization">Data Visualization</Link></li>
                <li><Link href="/workspace/dashboard-builder">Dashboard Builder</Link></li>
              </ul>
            </div>
            <div className="lp-footer-col">
              <h3>Workspace</h3>
              <ul>
                <li><Link href="/workspace">Overview</Link></li>
                <li><Link href="/workspace/smart-assistant">Smart Assistant</Link></li>
                <li><Link href="/workspace/reports">Reports</Link></li>
                <li><a href="#privacy">Privacy Architecture</a></li>
              </ul>
            </div>
          </div>
          <div className="lp-footer-bottom">
            <span>Zero telemetry · Offline-capable after initial load</span>
            <Link href="/workspace">Launch Workspace</Link>
          </div>
        </div>
      </footer>
    </SiteTheme>
  );
}
