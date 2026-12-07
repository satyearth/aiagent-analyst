# Cleanlytics Architecture

Cleanlytics runs as a static/client-heavy Next.js 16 App Router application where every data operation occurs inside the user's browser.

## Runtime Data Flow

1. **Upload & Worksheet Detection (`src/features/upload/`, `src/lib/parsing/`)**
   - `.xlsx` files are read via `read-excel-file/browser` with whitespace intact (`{ trim: false }`).
   - `.csv` files are decoded (`UTF-8`, `UTF-16LE/BE`, `Windows-1252`) and split via quote-aware record parsing (`splitDelimitedRecords`).
   - `workbook-structure.ts` segments 2D worksheets into distinct regions, detects offset or multi-row headers, strips summary/total footers and blank spacer rows cleanly, and distinguishes primary analytical tables from helper/reference/note areas.
   - Each uploaded file/workbook is saved inside an isolated project via `saveUploadBatch()` (`src/lib/storage/catalog.ts`), separating uploaded data from explicit sample projects (`sample-project.ts`).

2. **DuckDB-Wasm Engine & Storage (`src/lib/database/`, `src/lib/storage/`)**
   - `scripts/prepare-assets.mjs` stages self-hosted DuckDB WASM binaries and SHA-256-verified `json` and `parquet` extensions under `public/duckdb/`, served from same origin with `allow_community_extensions = false`.
   - Dataset payloads are converted to local Parquet snapshots stored in OPFS (`cleanlytics-originals`) with IndexedDB (`cleanlytics-data` v4) fallback for metadata, upload drafts (`beginnerUploads`), and binary blobs.

3. **Data Quality & Transformations (`src/features/cleaning/`, `src/lib/cleaning/`)**
   - `profiling.ts`, `data-analysis.ts`, and `workbook-analytics.ts` detect lossless whitespace/formatting issues (preselected) separately from user-confirmed changes (duplicates, missing values, category merges, outlier handling, cross-sheet relationships).
   - `pipeline.ts` executes cleaning steps inside DuckDB and saves immutable child versions (`parentId`, `rootOriginalId`) with Undo/Redo support.

4. **Spreadsheet Grid Preview (`src/features/spreadsheet/`, `src/lib/cleaning/preview-ops.ts`)**
   - Virtualized scroll grid displays paginated DuckDB queries with column-letter headers, drag resize, sorting, search, inline cell editing, diff highlights vs. original version, and Undo/Redo.

5. **Analytics, Charts & Exports (`src/features/dashboard/`, `src/lib/analytics/`, `src/lib/charts/`, `src/lib/exports/`)**
   - `activeProjectTables()` scopes analytics strictly to the active workbook (`workbookName::fingerprint`) or active root CSV table.
   - `workbook-analytics.ts` computes KPIs, period-aware business metrics, multi-chart datasets, and insights rendered via Apache ECharts (`src/components/ui/chart.tsx`).
   - Exports generate formula-safe CSV, multi-sheet XLSX (`fflate`), PNG charts, and multi-section PDF reports (`jspdf`) purely client-side.
