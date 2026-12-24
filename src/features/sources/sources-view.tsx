import Link from "next/link";
import { Glyph } from "@/components/ui/glyph";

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
      <Link className="excel-choice" href="/">
        <Glyph name="table" />
        <span><small>Analyst workspace</small><strong>Local files</strong>
          Attach CSV, TSV, delimited text, JSON, JSON Lines, Parquet or multiple workbooks.</span>
        <Glyph name="arrowRight" />
      </Link>
    </section>
  );
}
