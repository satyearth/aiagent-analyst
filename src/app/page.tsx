import Link from "next/link";
import { Brand } from "@/components/brand";
import { DashboardPreview } from "@/components/dashboard-preview";
import { Icon } from "@/components/icon";
import { FeatureSection, Navbar, Workflow } from "@/components/landing";

export default function Home() {
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <Navbar />
      <main id="main">
        <section className="shell hero">
          <div className="hero-copy">
            <div className="pill-row">
              <span className="pill">100% Browser-Local</span>
              <span className="pill">DuckDB-Wasm · OPFS · WebGPU AI</span>
            </div>
            <h1>Your Data. <br />Your Device. <br /><em>Your Insights.</em></h1>
            <p className="intro">Clean, profile, query, and build Power BI-grade dashboards right in your browser. Zero cloud uploads, zero API keys, and zero telemetry.</p>
            <div className="cta-row">
              <Link className="button primary" href="/workspace">Start Analyzing</Link>
              <Link className="button secondary" href="/workspace/import-data">Import Local File</Link>
            </div>
            <div className="format-strip" aria-label="Supported formats">
              <span>Supported formats:</span>
              <span>CSV</span>
              <span>Excel (.xlsx)</span>
              <span>JSON</span>
              <span>Parquet</span>
              <span>PDF &amp; .zip Backups</span>
            </div>
          </div>
          <div className="preview-field"><DashboardPreview /></div>
        </section>
        <FeatureSection />
        <Workflow />
        <section className="privacy shell" id="privacy">
          <span className="icon-tile"><Icon name="lock" /></span>
          <div>
            <p className="eyebrow">Privacy Architecture</p>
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
    </>
  );
}
