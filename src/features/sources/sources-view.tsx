import Link from "next/link";
import { Glyph } from "@/components/ui/glyph";

const upcoming = [
  { icon: "table", type: "Spreadsheets", formats: "CSV, Google Sheets, OpenDocument (.ods)" },
  { icon: "database", type: "Databases", formats: "MySQL, PostgreSQL, SQLite, Microsoft SQL Server" },
] as const;

export function SourcesView() {
  return (
    <section className="entry-page">
      <header className="entry-heading">
        <h1>Choose your data source</h1>
        <p>Start with a file on this device. Your browser does the analysis.</p>
      </header>
      <Link className="excel-choice" href="/upload">
        <Glyph name="spreadsheet" />
        <span><small>Available now</small><strong>Microsoft Excel</strong>
          Open a workbook (.xlsx) and preview its sheets.</span>
        <Glyph name="arrowRight" />
      </Link>
      <div className="source-later">
        <h2>Coming Soon</h2>
        {upcoming.map(source => (
          <div key={source.type}>
            <Glyph name={source.icon} />
            <p><strong>{source.type}</strong>{source.formats}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
