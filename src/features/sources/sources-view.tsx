import Link from "next/link";
import { Glyph } from "@/components/ui/glyph";

export function SourcesView() {
  return (
    <section className="entry-page">
      <h1>Choose your data source</h1>
      <Link className="excel-choice" href="/upload">
        <Glyph name="spreadsheet" />
        <span><small>Available on this device</small><strong>Microsoft Excel</strong>
          Open an .xlsx workbook and preview its sheets.</span>
        <Glyph name="chevron" />
      </Link>
      <div className="source-later">
        <h2>Coming Soon</h2>
        <p>CSV, Google Sheets and OpenDocument spreadsheets</p>
        <p>MySQL, PostgreSQL, SQLite and Microsoft SQL Server</p>
      </div>
    </section>
  );
}
