import Link from "next/link";
import { Brand } from "./brand";
import { Icon, type IconName } from "./icon";

export function Navbar() {
  return <header className="site-header"><nav className="shell nav" aria-label="Main navigation">
    <Brand /><div className="nav-links"><a href="#features">Features</a><a href="#workflow">How It Works</a><a href="#privacy">Privacy</a></div>
    <Link className="button launch" href="/workspace">Launch App</Link>
  </nav></header>;
}

const features: { icon: IconName; title: string; description: string }[] = [
  { icon: "clean", title: "Data Cleaning", description: "Tidy up missing values, duplicates, and inconsistent formats before you analyze." },
  { icon: "dashboard", title: "Interactive Dashboards", description: "Bring charts, tables, and key metrics together in one interactive view." },
  { icon: "ai", title: "Local AI", description: "Explore questions about your data with AI that runs on your device." },
  { icon: "shield", title: "Privacy", description: "Keep source files and analysis in your browser, under your control." },
];

export function FeatureSection() {
  return <section className="features section" id="features"><div className="shell">
    <p className="eyebrow">Features</p><h2>One toolkit for your data.</h2>
    <div className="feature-grid">{features.map(feature => <article className="feature-card" key={feature.title}>
      <span className="icon-tile"><Icon name={feature.icon} /></span><h3>{feature.title}</h3><p>{feature.description}</p>
    </article>)}</div>
  </div></section>;
}

const steps = [
  ["Import", "Choose a dataset from your device to open in your workspace."],
  ["Analyze", "Clean your columns, explore patterns, and ask questions locally."],
  ["Visualize", "Turn your findings into charts and assemble your dashboard."],
];

export function Workflow() {
  return <section className="shell section" id="workflow"><p className="eyebrow">How it works</p><h2>From file to insight.</h2>
    <ol className="steps">{steps.map(([title, description], i) => <li key={title}><span>{String(i + 1).padStart(2, "0")}</span><h3>{title}</h3><p>{description}</p></li>)}</ol>
  </section>;
}
