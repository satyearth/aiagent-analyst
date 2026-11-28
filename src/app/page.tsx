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
            <h1>Your Data. <br />Your Device. <br /><em>Your Insights.</em></h1>
            <p className="intro">Clean, explore, and visualize your data right in your browser. Your files stay on your device.</p>
            <Link className="button primary" href="/workspace">Start Analyzing</Link>
          </div>
          <div className="preview-field"><DashboardPreview /></div>
        </section>
        <FeatureSection />
        <Workflow />
        <section className="privacy shell" id="privacy">
          <span className="icon-tile"><Icon name="lock" /></span>
          <div><p className="eyebrow">Privacy</p><h2>Your files stay yours.</h2>
            <p>Processing and storage happen on your device. Your datasets, queries, and results stay out of remote servers and telemetry.</p></div>
        </section>
      </main>
      <footer className="shell"><Brand /><a href="#privacy">Privacy</a></footer>
    </>
  );
}
