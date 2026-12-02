# Module 12 — Reports & Export

The Reports & Export route is `/workspace/reports` (alongside reusable dataset exports in `/workspace/data-preview` and `/workspace/sql-editor`). It builds directly on Cleanlytics' local DuckDB-Wasm (`export.ts`, `xlsx.ts`, `sql-run.ts`), Apache ECharts (`chart.tsx`, `chart-renderer.ts`), `jsPDF` (`pdf.ts`), `fflate` ZIP streaming (`backup.ts`), Module 7 analytics, Module 8 saved SQL, Module 9 visualizations, Module 10 dashboards, and Module 11 AI insights strictly inside the browser.

## Implementation and verification checklist

### P0 — Professional Report Builder
- [x] Multi-page report workspace (`/workspace/reports`) with drag-and-drop/pointer element reordering, A4, Letter, custom page sizes, portrait/landscape orientation.
- [x] Add titles, headings, cover blocks, executive summaries, table of contents, methodology, conclusions, text, charts, KPIs, tables, pivot summaries, sanitized local images, dividers, and page-break elements.
- [x] Import elements from Module 7 analytics/techniques, Module 8 saved SQL queries, Module 9 visualizations, Module 10 dashboards/widgets, and dataset profiling/cleaning lineage.
- [x] Resize width (`half`/`full`), align (`left`/`center`/`right`), reorder across/within pages, duplicate, group/tag, and remove elements.
- [x] Configurable page margins, running headers, footers, automatic page numbers, and manual page breaks.
- [x] Undo/redo history, draft autosave, browser restart recovery, and Print Preview with clean print CSS.
- [x] Report library: create, rename, duplicate, search, favorites (`☆`/`★`), folders, tags, and confirmed deletion.
- [x] Clearly distinguish Linked elements (with manual Refresh & timestamp) from Independent snapshots.

### P1 — Professional Formatting & Templates
- [x] Custom fonts, primary/text/background colors, borders, spacing, reusable branding kits, and local logos.
- [x] Cover pages, Table of Contents, Methodology, Conclusions, and automatic evidence-based Executive Summaries from DuckDB calculations (and optional AI summaries).
- [x] Dynamic title/metadata tokens (`{dataset}`, `{date}`, `{rows}`, `{version}`).
- [x] Ten field-mapped business report templates (`Sales`, `Finance`, `Human Resources`, `Marketing`, `E-commerce`, `Education`, `Healthcare`, `Inventory`, `Supply Chain`, `Customer Analytics`) requiring explicit column mapping validation and preview before saving.
- [x] Auto-generate report from active dataset or Module 10 dashboard.
- [x] Specialized report modes: Comparative, Actual-vs-Target, Period Comparison, Statistical Summary, and Data Quality & Cleaning Audit reports.
- [x] Include explicit assumptions, analytical limitations, and data freshness metadata.
- [x] Timestamped Report Version History and snapshots with inspect/restore support.

### P2 — Advanced Export & Portability
- [x] Multi-page PDF export (`pdf.ts`) supporting A4/Letter/Custom sizes, Portrait/Landscape, margins, quality (`standard`/`high`), selected page ranges, repeated table column headers on page overflow, searchable text, cover page, TOC, and high-DPI ECharts PNGs.
- [x] Multi-worksheet Excel `.xlsx` export (`xlsx.ts`) including Executive Summary & KPIs, Data/Query sheet with frozen header panes (`pane state="frozen"`), auto-filters (`autoFilter`), explicit column widths, numeric formatting, Report sections/chart tables, and Lineage Audit sheets. Honest disclosure that native OOXML chart objects are omitted in favor of structured KPI/chart data worksheets.
- [x] Expanded format export center supporting CSV, TSV, JSON, Parquet, XLSX, Chart PNG/JPEG/SVG, Report PDF/PNG, and Portable Report JSON.
- [x] Scoped dataset exports: complete dataset, filtered data, selected columns, selected row ranges, custom filenames, preview/summary before download — never silently truncating data.
- [x] Portable Report JSON export/import with optional bounded data snapshot, strict Zod validation (`report-schema.ts`), and explicit user confirmation.
- [x] Full ZIP backup & restore integration (`backup.ts` + `catalog.ts`) covering all reports, pages, versions, branding kits, visualizations, dashboards, models, queries, and AI conversations with project isolation and restart recovery.

### Verification & Regression
- [x] Pass `--module12-core`, `--module12-templates`, and `--module12-exports` in Microsoft Edge and Playwright Chromium (`external === []`).
- [x] Capture and inspect desktop, tablet, and dark mobile screenshots.
- [x] Run representative 10K, 100K, and 1M-row benchmarks and verify all Modules 1–12 & Phase 1 regressions, `npm run lint`, `npm run build`, and `npm audit`.

## Benchmarks (`--bench12`) & Verification Results

- **10,000 rows (`--bench12`)**: Auto Executive Summary generation `2952 ms`, Multi-page PDF generation `452 ms`
- **100,000 rows (`--bench12`)**: Auto Executive Summary generation `4401 ms`, Multi-page PDF generation `369 ms`
- **1,000,000 rows (`--bench12`)**: Auto Executive Summary generation `18340 ms`, Multi-page PDF generation `350 ms`
- **Microsoft Edge (offline, `external === []`)**: All 33 regression & feature suites passed (`test:import`, `--phase1-*`, `--bi`, `--upgrade`, `--delivery`, `--security`, `--module7-*`, `--module8-*`, `--module9-*`, `--module10-*`, `--module11-*`, `--module12-*`).
- **Playwright Chromium (`chromium-1248`, offline, `external === []`)**: `--module12-core`, `--module12-templates`, and `--module12-exports` passed; desktop (`1280×800`), tablet (`768×1024`), and dark mobile (`390×844`) screenshots verified with zero horizontal overflow.
- **Build & Security**: `npm run lint` (`0` errors), `npm run build` (19 static/SSG outputs), and `npm audit` (`0` vulnerabilities) passed.

## Known Export & Browser Limitations

- **Native Excel Charts / Pivot Caches**: Cleanlytics' dependency-free OOXML `.xlsx` writer (`xlsx.ts`) generates genuine multi-worksheet workbooks with frozen header panes (`pane state="frozen"`), `autoFilter`, bold headers, explicit column widths, and numeric formats, without native binary Excel charts or `.xl/pivotCache` records; structured summary/KPI and chart data tables are written on dedicated worksheets instead.
- **Excel Row Limit**: Single Excel worksheets cap at `1,048,576` rows per OOXML specification; export datasets larger than 1M rows via `CSV`, `TSV`, or `Parquet`.
- **PDF Table Preview Cap & Report PNG Summary**: PDF inline tables render up to `100` rows × `8` columns per section with an explicit overflow notice pointing users to complete CSV/XLSX exports; `Export Report PNG` renders a summary canvas of page 1 cards rather than full multi-page scroll capture.
- **Portable Report JSON Data Cap**: Optional embedded dataset snapshots in Portable Report JSON cap at `5,000` rows cleanly (`truncated: true` metadata preserved).
