# Analyst Architecture

The Next.js App Router serves the client workspace at /. The manual workbook routes share the existing browser catalog. src/lib/agent/execute.ts checks attachment identity and validates result shape. Provider output selects a local tool through a Zod schema. SQL passes through src/lib/database/select.ts. DuckDB-Wasm executes calculations in the browser. Provider requests require opt-in. See [provider boundaries](PROVIDERS.md).

Chat records use revision-checked analyst.chat.* keys in the preferences store of cleanlytics-data v4. The first open migrates the earlier analyst-conversations store. Chat-inclusive restores validate source references before remapping IDs and inserting chats in the project transaction. The analyst-vault database is independent. Existing OPFS originals and theme keys keep their legacy names.

Chat chart rendering reuses ECharts. Maps require named longitude and latitude columns with valid numeric ranges. The bundled [Natural Earth land polygons](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_land.geojson) are public domain, generalized at 1:110m. Coordinates render locally without tile or geocoding requests.

## Analytical scope and evidence (2026-12-13)

The workbook flow uses /sources, /upload, /preview, /clean, /cleaned, /dashboard and /report. The original blob stays separate from regenerated exports. worksheetRow resolves source offsets and excluded rows. Formula metadata describes cached values. Analyst does not evaluate Excel expressions.

computeWorkbookAnalysis shares one promise between dashboard and report. The key includes active table identity, workbook versions, schema, relationships, domain and filters. Failed requests are evicted. Superseded computations can still finish in the background.

- semantic-analysis.ts identifies non-additive and identifier fields. domain-plan.ts compiles eligible distinct entity counts, weighted ratios, variance, intervals and snapshot thresholds into a single DuckDB query.
- Sales calculations distinguish recorded values, gross amounts and explicit currency discounts. Lookup keys must be unique after trimming. Missing costs suppress profit. Expenses are aggregated independently. Operating results require compatible currency and matching boundary months.
- sales-pivots.ts ranks groups in DuckDB using a filtered projection. Each comparison returns the first ten groups and the last for comparison. Cumulative percentages use the selected total. Price and amount distributions use equal-width bins. Supporting rows are capped at 50.
- Two shared identifiers are tested together when neither works alone. Both parts must be present, all fact rows must match, and the lookup must remain unique after trimming. Both key columns are persisted with the existing model relationship. Analysis rechecks uniqueness before joining.
- A suspected copy must have the same ordered schema, types, row count and records including multiplicity. DuckDB EXCEPT ALL checks the records. Unverified candidates stay independent. Compatible sales registers with unique, complete transaction keys and non-overlapping dates combine by default via UNION ALL. Users can disable this. Combined scope omits lookup-based profit.
- The first active table anchors saved dashboard filters. The optional tableId selects a table explicitly. Workbook planning runs independently of the last worksheet tab. planDomain checks field roles before compiling queries. Payroll and attendance are separate facts. Education compares recorded marks to subject thresholds. Budgets are compared at month and category level. Inventory uses the latest dated snapshot with one row per product and location, while support tickets remain separate.
- Dashboard and report share verifiedWorkbookFacts. The optional local model can prioritize indexed findings, KPI values and chart comparisons. Both calculation and display text come from the verified results.
- Optional WebLLM setup is in Settings. A worker requests JSON with explicit schemas. Narrative output selects existing facts by index. Cleaning notes are constrained to actions already supported by the deterministic scan. No generated SQL or executable text is accepted.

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
