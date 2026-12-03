import Link from "next/link";
import { Brand } from "@/components/brand";
import { DashboardPreview } from "@/components/dashboard-preview";
import { Icon } from "@/components/icon";
import { FeatureSection, Navbar, Workflow } from "@/components/landing";
import { SiteTheme } from "@/components/site-theme";

export default function Home() {
  return (
    <SiteTheme>
      <a className="skip" href="#main">Skip to content</a>
      <Navbar />
      <main id="main">
        <section className="shell hero">
          <div className="hero-copy">
            <span className="hero-kicker"><i aria-hidden="true" />100% browser-local BI engine</span>
            <h1>Analyze data on <em>your device.</em></h1>
            <p className="intro">Clean, profile, query, and build Power BI-grade dashboards right in your browser. Zero cloud uploads, zero API keys, and zero telemetry.</p>
            <div className="cta-row">
              <Link className="button primary" href="/workspace">Start Analyzing</Link>
              <Link className="button secondary" href="/workspace/import-data">Import Local File</Link>
            </div>
            <dl className="format-strip"><div><dt>Import formats</dt><dd>CSV, Excel (.xlsx), ODS, JSON, Parquet</dd></div><div><dt>Export &amp; portability</dt><dd>Multi-page PDF, XLSX &amp; .zip archives</dd></div></dl>
          </div>
          <div className="preview-field"><DashboardPreview /></div>
        </section>
        <FeatureSection />
        <Workflow />
        <section className="privacy shell" id="privacy">
          <span className="icon-tile"><Icon name="lock" /></span>
          <div>
            <h2>Your files stay on your device.</h2>
            <p>All parsing, SQL compilation, cleaning snapshots, statistical aggregations, chart rendering, and report exports execute locally via DuckDB-Wasm, IndexedDB, and OPFS. Optional WebGPU AI weights download only with your explicit consent.</p>
            <div className="privacy-list">
              <span>No backend database</span>
              <span>No mandatory API keys</span>
              <span>Formula-injection safe exports</span>
              <span>Offline-ready after load</span>
            </div>
          </div>
        </section>
      </main>
      <footer className="shell"><Brand /><a href="#privacy">Privacy &amp; Architecture</a></footer>
    </SiteTheme>
  );
}
