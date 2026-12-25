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
   - `.xlsx` files are read via `read-excel-file/browser` with whitespace intact (`{ trim: false }`), with an iterative fallback reader bounded to OOXML limits.
   - `.csv`/`.tsv`/`.txt` files are decoded (`UTF-8`, `UTF-16LE/BE`, `Windows-1252`) with BOM stripping and split via quote-aware record parsing (`splitDelimitedRecords`). Head-slice previews never apply footer or column clipping from truncated samples.
   - `workbook-structure.ts` segments 2D worksheets into distinct regions, detects offset or multi-row headers, strips summary/total footers and blank spacer rows cleanly, and distinguishes primary analytical tables from helper/reference/note areas.
   - Each uploaded file/workbook is saved inside an isolated project via `saveUploadBatch()` (`src/lib/storage/catalog.ts`), separating uploaded data from explicit sample projects (`sample-project.ts`).

2. **DuckDB-Wasm Engine & Storage (`src/lib/database/`, `src/lib/storage/`)**
   - `scripts/prepare-assets.mjs` stages self-hosted DuckDB WASM binaries and SHA-256-verified `json` and `parquet` extensions under `public/duckdb/`, served from same origin with `allow_community_extensions = false`, `autoinstall_known_extensions = false`, and `lock_configuration = true`.
   - Metadata (`datasets`, `projects`, `preferences`, `garbage`) and upload drafts (`beginnerUploads`) live in IndexedDB (`cleanlytics-data` v4). Binary blobs (`originals`) use OPFS (`cleanlytics-originals`) with IndexedDB fallback.

3. **Data Quality & Transformations (`src/features/cleaning/`, `src/lib/cleaning/`)**
   - `profiling.ts`, `data-analysis.ts`, and `workbook-analytics.ts` detect lossless whitespace/formatting issues (preselected) separately from user-confirmed changes (duplicates, missing values, category merges, outlier handling, cross-sheet relationships).
   - `pipeline.ts` executes cleaning steps inside DuckDB and saves immutable child versions (`parentId`, `rootOriginalId`) with Undo/Redo support.

4. **Spreadsheet Grid Preview (`src/features/spreadsheet/`, `src/lib/cleaning/preview-ops.ts`)**
   - Virtualized scroll grid displays paginated DuckDB queries with column-letter headers, drag resize, sorting, search, inline cell editing, diff highlights vs. original version, and Undo/Redo.

5. **Analytics, Charts & Exports (`src/features/dashboard/`, `src/lib/analytics/`, `src/lib/charts/`, `src/lib/exports/`)**
   - `activeProjectTables()` scopes analytics strictly to the active workbook (`workbookName::fingerprint`) or active root CSV table.
   - `workbook-analytics.ts` computes KPIs, period-aware business metrics, multi-chart datasets, and insights rendered via Apache ECharts (`src/components/ui/chart.tsx`).
   - Exports generate formula-safe CSV/TSV (headers and string-bearing types neutralized), multi-sheet XLSX (`fflate`, OPC `.rels`, case-insensitive sheet dedupe), PNG charts, and multi-section PDF reports (`jspdf`) purely client-side.

## Manual Excel Workflow

**Upload -> Preview -> Clean -> Dashboard -> Report** (`/sources`, `/upload`, `/preview`, `/clean`, `/cleaned`, `/dashboard`, `/report`)

1. Choose an `.xlsx` workbook (use Attach in chat for CSV, TSV, delimited text, JSON, JSON Lines, or Parquet) and review uncertain table selections.
2. **Clean workbook** checks related sheets together and presents recommended changes, row counts, financial impact when available, and proposed sheet joins. **Approve & Clean** creates derived working versions; missing descriptions and outliers remain intact by default.
3. **Generate Dashboard** analyzes the active workbook regardless of the last worksheet viewed. Saved filters carry into **Report**.
4. **Prepare PDF Report** previews paginated output in-browser and saves the same PDF. Download the original workbook to preserve formulas and formatting; regenerated Excel exports contain values.
5. Optional browser-local WebLLM uses SmolLM2-360M-Instruct ([Apache-2.0 model card](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct)). WebLLM lists roughly 376 MB GPU memory (q4f16) or 580 MB (q4f32), with 210–340 MB estimated downloads. No model is required.
