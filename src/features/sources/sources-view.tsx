"use client";

import Link from "next/link";
import { Glyph } from "@/components/ui/glyph";
import type { IconGlyphName } from "@/lib/utils/icons";

interface DataSourceItem {
  id: string;
  name: string;
  subtitle: string;
  badge: "Available" | "Coming Soon";
  icon: IconGlyphName;
  href?: string;
}

const SPREADSHEET_SOURCES: DataSourceItem[] = [
  {
    id: "excel",
    name: "Microsoft Excel",
    subtitle: "Multi-sheet .xlsx workbooks with formulas, headers, and lookup tables.",
    badge: "Available",
    icon: "spreadsheet",
    href: "/upload",
  },
  {
    id: "csv",
    name: "CSV",
    subtitle: "Comma- and tab-delimited text exports.",
    badge: "Coming Soon",
    icon: "file",
  },
  {
    id: "google-sheets",
    name: "Google Sheets",
    subtitle: "Direct browser import from shared sheets.",
    badge: "Coming Soon",
    icon: "cloud",
  },
  {
    id: "ods",
    name: "OpenDocument Spreadsheet",
    subtitle: "LibreOffice and OpenOffice .ods workbooks.",
    badge: "Coming Soon",
    icon: "table",
  },
];

const DATABASE_SOURCES: DataSourceItem[] = [
  {
    id: "mysql",
    name: "MySQL",
    subtitle: "Read-only query snapshots and tables.",
    badge: "Coming Soon",
    icon: "database",
  },
  {
    id: "postgresql",
    name: "PostgreSQL",
    subtitle: "Schema inspection and table imports.",
    badge: "Coming Soon",
    icon: "database",
  },
  {
    id: "sqlite",
    name: "SQLite",
    subtitle: "Local .sqlite / .db database files.",
    badge: "Coming Soon",
    icon: "database",
  },
  {
    id: "sqlserver",
    name: "Microsoft SQL Server",
    subtitle: "Enterprise relational views and tables.",
    badge: "Coming Soon",
    icon: "database",
  },
];

function SourceSection({ title, items }: { title: string; items: DataSourceItem[] }) {
  return (
    <section className="ds-section" aria-label={title}>
      <h2 className="ds-section-title">{title}</h2>
      <div className="ds-grid">
        {items.map(item => {
          const available = item.badge === "Available" && Boolean(item.href);
          if (available && item.href) {
            return (
              <Link key={item.id} href={item.href} className="ds-card ds-card-active">
                <div className="ds-card-top">
                  <span className="ds-icon ds-icon-active">
                    <Glyph name={item.icon} />
                  </span>
                  <span className="ds-badge ds-badge-active">{item.badge}</span>
                </div>
                <div className="ds-card-body">
                  <h3>{item.name}</h3>
                  <p>{item.subtitle}</p>
                </div>
                <span className="ds-card-cta">
                  <span>Continue with Excel</span>
                  <Glyph name="arrowRight" />
                </span>
              </Link>
            );
          }

          return (
            <div
              key={item.id}
              className="ds-card ds-card-disabled"
              aria-disabled="true"
            >
              <div className="ds-card-top">
                <span className="ds-icon">
                  <Glyph name={item.icon} />
                </span>
                <span className="ds-badge">{item.badge}</span>
              </div>
              <div className="ds-card-body">
                <h3>{item.name}</h3>
                <p>{item.subtitle}</p>
              </div>
              <span className="ds-card-muted-note">Not yet available</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SourcesView() {
  return (
    <div className="ds-page">
      <header className="ds-header">
        <div>
          <h1>Choose your data source</h1>
          <p className="ds-subtitle">
            Start by selecting a spreadsheet on your device. Every file is inspected and analyzed directly inside your browser.
          </p>
        </div>
        <Link href="/files" className="ws-tool">Open My Files</Link>
      </header>

      <SourceSection title="Spreadsheets" items={SPREADSHEET_SOURCES} />
      <SourceSection title="Databases" items={DATABASE_SOURCES} />
    </div>
  );
}
