# AnalysisLab — Progress Log

Last updated: 2026-12-19

Current milestone: **Comparable grades and shorter executive reports**. See the latest dated entry for verification and remaining scope.

---

## 1. Completed Tasks

### Documentation & Handoff Setup
- Updated `AGENTS.md` with complete privacy invariants, architecture rules, Git/commit policy, verification requirements, and hackathon tool-disclosure requirements.
- Created `docs/BLUEPRINT.md` defining end-to-end client-side architecture, OPFS/IndexedDB storage, DuckDB-Wasm worker design, domain contracts, module specs (all 10 workspace routes), and milestone roadmap.
- Created `docs/PROGRESS.md` capturing verified baseline status, known gaps, and M1 handoff specifications.

### M0 — Repository Foundation, Landing Page & Workspace Shell *(Verified)*
- **Project setup** (`package.json`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`, `.gitignore`):
  - Next.js `16.4.6` (App Router, `--webpack`), React `19.3.1`, TypeScript `5.9.3` (`strict: true`), Tailwind CSS `4.3.5`, ESLint `9.39.5`.
- **Marketing Landing Page** (`src/app/page.tsx`, `src/app/globals.css`, `src/components/brand.tsx`, `src/components/icon.tsx`, `src/components/landing.tsx`, `src/components/dashboard-preview.tsx`):
  - Accessible skip link, navbar with `Launch App` CTA (`/workspace`), hero section with illustrative SVG `DashboardPreview`, 4-card feature grid, 3-step workflow, privacy section, and responsive breakpoints (`900px`, `600px`, `380px`).
- **Workspace Shell & Routing** (`src/app/workspace/layout.tsx`, `workspace-shell.tsx`, `workspace.css`, `modules.ts`, `glyph.tsx`, `page.tsx`, `[module]/page.tsx`, `views.tsx`):
  - 10 static/SSG workspace routes: `/workspace` (`overview`), `projects`, `import-data`, `data-preview`, `cleaning-studio`, `analytics`, `dashboard-builder`, `smart-assistant`, `reports`, and `settings`.
  - Collapsible desktop sidebar, mobile drawer toggle, breadcrumb navigation, persistent light/dark theme toggle via `localStorage` (`cleanlytics.workspace.theme`, `.ws[data-dark="true"]`), and `"Local only"` privacy indicator.
  - `Overview` welcome banner, quick action cards, and `DashboardBuilder` 3-panel canvas/inspector skeleton (`Fields`, `Visualizations`, `Filters`).
- **Verified checks on baseline**:
  - `npm run lint` (`eslint .`) passed with exit code `0`.
  - `npm run build` (`next build --webpack`) compiled cleanly with exit code `0`, generating 13 static/SSG pages.

---

## 2. Local Data Import and Preview (verified 2026-11-29)

- `src/app/workspace/import-data.tsx` validates dropped or selected files, supports worksheet selection and displays up to 100 rows before import. The bundled retail CSV sample uses the same flow.
- `src/lib/data/engine.ts` uses a dedicated DuckDB-Wasm worker for CSV, JSON and Parquet, and imports locally decoded XLSX sheets. DuckDB infers the schema and counts rows. Worker, WASM and extensions are served from the app origin.
- `src/lib/data/catalog.ts` preserves the original source in OPFS or IndexedDB. The dataset catalog and active selection persist across reloads. `DatasetProvider` shares selection across workspace routes.
- `DataGrid` in `src/app/workspace/data-preview.tsx` displays column types and nulls and issues DuckDB queries for global search, column filters, native-type sorting and 25-row pages.
- `npm run lint` and `npm run build` passed. The build generated all 13 static pages.
- `npm run test:import` passed in headless Edge against the production build. Coverage includes all four formats, alternate worksheet selection, six invalid inputs, drag-and-drop, quoted values and headers, filtering, sorting, pagination, switching and reloading datasets, and preservation of original CSV bytes with OPFS disabled. External requests were blocked during the tests.
- Tool disclosure for this slice includes OpenAI Codex, DuckDB-Wasm, TanStack Table, read-excel-file, idb and Playwright Core. Test fixtures were created with openpyxl and PyArrow.

## Project management checkpoint

IndexedDB v2 in `catalog.ts` groups existing imports into My workspace. The Projects route supports create, open, rename, duplicate and confirmed deletion. Overview lists recently opened projects and active dataset dimensions. Dataset selection persists per project. Copies share immutable file bytes, and OPFS cleanup retries after interruptions. New imports record source sizes; legacy sizes are read from local file metadata when available.

Project checkpoint verification passed production build, lint and headless Edge import and project CRUD tests, including selection restore and access to originals after deleting a duplicate.

## Cleaning Studio checkpoint

- `cleaning.ts` computes duplicate and missing counts, distinct counts, whitespace, majority-type exceptions and Tukey IQR outliers in DuckDB. The UI explains the quality score.
- `cleaning-studio.tsx` previews suggested and manual operations, changed examples, SQL and affected-row counts. Cast validation checks the entire column before apply.
- Applied changes persist as independent Parquet datasets. Cleaning history records parentage, affected rows and timestamps. Undo and redo navigate saved versions, including branches. The original file and prior snapshots remain available.
- Lint and production build passed. The Edge suite verified profiling, reviewed transformations, conversion failure, persisted snapshots, undo/redo, original preservation, v1 migration, actual browser restart and final OPFS cleanup, alongside existing import regressions.
- OpenAI Codex implemented these checkpoints using the existing local runtime and Playwright dependencies.

## Workspace integration checkpoint

The toolbar switches projects and scopes its dataset selector to the current project. Projects displays both logical dataset sizes and the browser-reported origin storage estimate when available. The final production build generated 13 static pages, lint passed, and the full Edge suite passed with external requests blocked during the import and cleaning flows. The mobile check exercised project switching, empty state and dark Cleaning Studio at 375 CSS pixels.

## 3. Remaining work

- CSV uses a comma delimiter and header row. Additional CSV settings and legacy formats remain roadmap items.
- Additional roadmap items include the preview column inspector, pinning and visibility controls, and advanced cleaning transforms such as split-column and outlier capping.
- Remaining roadmap work includes time-series anomaly models, additional overview metrics, M5 local assistant, M6 exports and settings, and M7 cross-browser and deployment verification.
- The landing page uses its original light palette.

## Analytics checkpoint

DuckDB computes filtered descriptive statistics, Pearson correlation, quartiles, IQR outlier counts, category aggregates, histograms and date trends. ECharts renders bounded results locally. OpenAI Codex implemented the module. Production build, lint and the Edge BI fixture passed, including numerical accuracy, null handling and combined category/date filters.

## SQL Editor checkpoint

The SQL Editor compiles a bounded SELECT grammar over the active dataset, allows analytical functions and grouping, and streams results through a cancellable DuckDB connection. Saved SQL and the most recent 30 successful queries persist per dataset. Lint, production build and Edge tests passed for real grouped results, visualization, saved-query restore, cancellation and rejection of mutations, external readers, alternate tables, multiple statements and excessive row limits.

## Dashboard Builder checkpoint

- `dashboard-builder.tsx` and `dashboard-grid.tsx` integrate Apache ECharts and Gridstack.js with the existing workspace canvas and inspector. Widgets support chart type, fields, aggregation, sorting, color, labels, drill field, duplication and deletion. Layouts and filters are stored in IndexedDB with the dataset version.
- `boards.ts` runs bounded dataset aggregates and saved analytical queries. Global filters apply to the source, category clicks cross-filter sibling charts, and mapped drill fields change the selected chart dimension. Retail overview and Product mix use the bundled retail CSV.
- Browser verification covers all eleven widget types, chart clicks affecting a sibling KPI, drill dates, global filtering of saved SQL, real pointer drag/resize with persisted coordinates, widget deletion, presentation mode, multiple dashboards, and mobile dark layout. The BI suite runs with `npm run test:import -- --bi`; the original regression suite uses `npm run test:import`.
- OpenAI Codex implemented these checkpoints using DuckDB-Wasm, ECharts, Gridstack.js, IndexedDB and Playwright Core.
- Final verification passed lint, the production build (14 static pages), the existing Edge regression suite and the BI suite with local fixtures, finite-value checks and an IQR anomaly.

## Smart Assistant checkpoint

OpenAI Codex integrated optional WebLLM SmolLM2 360M quantized variants in a terminable browser worker with explicit model loading and IndexedDB caching, plus grammar-constrained SQL output (`response_format: { type: "grammar" }`) in `src/lib/data/model.worker.ts`. The deterministic fallback in `src/lib/data/assistant.ts` uses the restricted SQL engine and local profiling, supporting row counts, unique/distinct counts, summary stats, top-N/bottom-N rankings, grouped charts/trends, correlations, and cleaning diagnostics; `src/app/workspace/assistant.tsx` renders inline charts alongside tables, supports Enter submission, history persistence, and pin-to-dashboard confirmation. Hardware WebGPU inference verification is tracked separately (`npm run test:import -- --model`).

## Reports, Local Exports & Project Backup/Restore checkpoint

- **Local Exports** (`src/lib/data/export.ts`, `src/lib/data/xlsx.ts`, `src/lib/data/download.ts`, `src/app/workspace/export-controls.tsx`): DuckDB-Wasm exports filtered/sorted `DataPreview` views and `SqlEditor` query results locally to `CSV`, `JSON`, `Parquet`, and streaming OOXML `XLSX` (`fflate`) with abort/cancel support.
- **Reports & PDF Export** (`src/app/workspace/reports.tsx`, `src/lib/data/reports.ts`, `src/lib/data/pdf.ts`, `src/lib/data/chart-option.ts`): Multi-report persistence per dataset, editable sections (KPI, summary, analytical findings, cleaning history, data table, charts, saved SQL, dashboard widgets), print preview/CSS, dataset export controls, and direct client-side `.pdf` generation via `jspdf` + offscreen ECharts canvas rendering.
- **Project Backup & Restore** (`src/lib/data/backup.ts`, `src/lib/data/catalog.ts`, `src/app/workspace/projects.tsx`, `src/app/workspace/datasets.tsx`): Exports self-contained `.cleanlytics.zip` project archives (`manifest.json` + binary dataset originals) via `fflate`, and restores projects with strict `zod` schema validation, 512 MB zip-size guard, fresh UUID remapping, and OPFS/IndexedDB persistence.
- **Tool disclosure**: OpenAI Codex initiated Phase 5 export controls and WebLLM grammar constraints; Antigravity (Gemini 4 Hydrogen) completed assistant fallback enhancements, shared chart options, `jspdf` PDF report export, `fflate` + `zod` project backup/restore, and expanded delivery verification tests.
- **Remaining roadmap**: Landing page (`src/app/globals.css`) retains its original light palette; Firefox/Safari and live public Vercel deployment are out of local scope (not deployed without authorization).

## Batch 1 — Design System, Workspace UX & Advanced Import Wizard *(Verified)*

- **Landing Page & Workspace UX** (`src/app/page.tsx`, `src/app/globals.css`, `src/components/landing.tsx`, `src/app/workspace/workspace.css`, `src/app/workspace/workspace-shell.tsx`): Added sticky header/toolbar, supported format & privacy badges, 6-card capability grid, 4-step workflow, active-dataset sidebar badge, and reusable CSS tokens/primitives (cards, badges, tabs, density, sticky columns, insight cards, drop zones).
- **Advanced Import Wizard** (`src/lib/data/engine.ts`, `src/app/workspace/import-data.tsx`): Added 3-step import workflow with CSV delimiter/header/range selection, Excel sheet/range selection, multi-worksheet batch import into separate datasets, column include/rename/type configuration (`materializeConfigured`), file-size & dimension display, and replacement confirmation when edits exist.
- **Verification**: `npm run lint`, `npm run build` (15 static outputs), and `npm run test:import` passed.

## Batch 2 — Excel-Style Data Preview, Advanced Cleaning Studio & Analytics *(Verified)*

- **Excel-Style Data Preview** (`src/app/workspace/data-preview.tsx`, `src/app/workspace/workspace.css`): Upgraded TanStack Table integration with drag column resizing, column reordering (`←`/`→`), column visibility toggles, sticky pinned column support, CSS row-number counters, compact/comfortable density toggle, configurable page size (25/50/100/250) with windowed rendering above 50 rows, type badges (`#`, `Aa`, `Cal`, `T/F`), and inline DuckDB column statistics.
- **Advanced Cleaning Studio** (`src/lib/data/cleaning.ts`, `src/lib/data/cleaning-options.ts`, `src/app/workspace/cleaning-studio.tsx`): Added visual quality score meter and issue-breakdown KPI cards, configurable key-column deduplication (`Deduplicate by columns`), `Normalize spaces`, `Title case`, `Split column`, `Merge columns`, `Cap outliers (IQR)`, and `Remove outliers (IQR)` while preserving Parquet version history and undo/redo.
- **Advanced Analytics** (`src/lib/data/analytics.ts`, `src/lib/data/chart-option.ts`, `src/app/workspace/analytics.tsx`): Added `treemap` chart support, automated explainable insights computed via DuckDB (`deriveInsights`), lazy-loaded multi-column Pearson correlation matrix (`correlationMatrix`), and one-click `Add to dashboard`.
- **Verification**: `npm run lint`, `npm run build` (15 static outputs), `npm run test:import`, and `npm run test:import -- --bi` passed.

## Batch 3 — Power BI Dashboard Builder, SQL Editor & Smart Assistant *(Verified)*

- **Power BI Dashboard Builder** (`src/app/workspace/dashboard-builder.tsx`, `src/lib/data/board-types.ts`, `src/lib/data/boards.ts`, `src/lib/data/analytics.ts`, `src/app/workspace/chart.tsx`, `src/lib/data/backup.ts`): Added three-panel layout with draggable field pills & drop zones for Dimension/Measure, custom calculated measure expressions (`compileMeasureExpr` validated against strict allowlist), multi-page dashboard tabs, 3 auto-mapped dashboard templates (`Executive Summary`, `Distribution & Spread`, `Correlation & Matrix`), legend toggle, and JSON layout export.
- **Professional SQL Editor** (`src/app/workspace/sql-editor.tsx`): Added clickable schema explorer chips and SQL clause snippet insertion, plus one-click `Add to dashboard` for executed queries.
- **Smart AI Assistant** (`src/app/workspace/assistant.tsx`): Added schema-aware suggested prompt chips and clear capability badges for `WebGPU` vs `Deterministic SQL Fallback`.
- **Verification**: `npm run lint`, `npm run build` (15 static outputs), `test:import`, `--bi`, `--delivery`, and `--security` passed.

## Batch 4 — Projects Cards, Messy Retail Hackathon Demo & Final E2E Verification *(Verified)*

- **Projects Cards** (`src/app/workspace/projects.tsx`, `src/lib/data/catalog.ts`, `src/app/workspace/datasets.tsx`): Upgraded `Projects` to display per-project cards with live dataset counts, recorded storage bytes, last-opened timestamps, active status badge, and integrated backup/restore controls.
- **Messy Retail Hackathon Demo** (`public/samples/retail-messy-demo.csv`, `src/lib/data/sample-project.ts`, `src/app/workspace/import-data.tsx`): Added `Raw retail transactions (messy).csv` containing intentional whitespace, mixed casing, missing values, duplicates, and an extreme outlier alongside `Sample retail sales.csv` in `Retail Sales Demo`, plus a one-click `Load messy demo dataset` button in Import Data.
- **Upgrade Verification Suite** (`tests/upgrade.mjs`, `tests/import.mjs`): Added `--upgrade` browser verification covering multi-worksheet Excel import, Data Preview density/reorder/pin/visibility/stats, advanced Cleaning Studio transforms, Analytics Treemap/insights/correlation/pin, Dashboard Builder templates/pages/custom measures/legend/JSON export, SQL schema chips/pin, Smart Assistant prompt chips, and Projects cards.

## Import Data Overhaul — 12 Data Sources, Auto-Detection & Beginner-Friendly UI *(Verified)*

- **Multi-Format Browser Parsers & Security** (`src/lib/data/import-parsers.ts`, `src/lib/data/engine.ts`, `scripts/duckdb-assets.mjs`): Added auto-detection for encoding (`UTF-8`, `UTF-16LE/BE`, `Windows-1252`), delimiter (`,`, `\t`, `;`, `|`), headers, duplicate/missing columns, and magic-byte validation across `.xlsx`, `.ods` (`fflate` + XML with 512 MB zip-bomb limit), `.csv`, `.tsv`, `.txt`, `.json`, `.jsonl`, `.ndjson`, `.parquet`, `.xml` (`DOMParser` with `DOCTYPE`/`ENTITY` XXE guard & 50 MB cap), and digitally generated `.pdf` tables (`pdfjs-dist` with self-hosted `/pdf/pdf.worker.min.mjs`).
- **Combine Datasets & 10-Domain Sample Gallery** (`src/lib/data/combine.ts`, `src/lib/data/samples.ts`, `public/samples/*.csv`): Added local `Append (UNION ALL BY NAME)` and `INNER/LEFT/RIGHT/FULL` joins saving Parquet snapshots, plus 11 curated clean/messy synthetic sample datasets spanning Sales, Finance, HR, Marketing, E-commerce, Education, Healthcare, Inventory, Supply Chain, and Customer Analytics.
- **Simple Beginner-Friendly UI** (`src/app/workspace/import-data.tsx`, `src/app/workspace/workspace.css`, `.gitignore`, `eslint.config.mjs`): Compact 3-step Upload Files flow with collapsed-by-default advanced options, multi-file queue with cancellation, Paste Data, editable Blank Table, Sample Datasets gallery, and Combine Datasets tabs.
- **Verification**: `npm run test:import -- --import-all` passed all 11 checks (TSV/TXT/JSONL/NDJSON/duplicate-headers/Windows-1252, XML, ODS sheet pick, PDF tables, Paste, Blank Table, Samples, Multi-file, Combine join, XXE/malformed rejection, and 375px dark mobile UI) with external requests blocked.

## Production & Hackathon Readiness checkpoint

- **Settings & Shared Theme** (`src/app/workspace/settings.tsx`, `src/app/workspace/theme.ts`, `src/app/workspace/workspace-shell.tsx`, `src/lib/data/catalog.ts`): Implemented theme switching synced with `WorkspaceShell`, local storage inventory (`storageInventory`), orphaned OPFS cleanup (`collectGarbage`), WebGPU & WebLLM cache inspection/clearing, privacy disclosure, and confirmed full data reset (`clearAllWorkspaceData` + DuckDB table discard).
- **Guided Onboarding & Lazy Route Splitting** (`src/lib/data/sample-project.ts`, `src/app/workspace/views.tsx`, `src/app/workspace/[module]/page.tsx`): Added 5-step guided workflow and one-click `"Launch guided sample project"` provisioning `"Retail Sales Demo"` with computed dashboards, saved SQL query, and saved Executive Summary report; converted `[module]/page.tsx` to `next/dynamic` module chunks.
- **Security Hardening** (`src/lib/data/export.ts`, `src/lib/data/engine.ts`, `src/lib/data/backup.ts`, `src/app/workspace/import-data.tsx`): Added CSV formula-injection neutralization for leading `=`, `+`, `-`, `@`, `\t`, `\r` text cells; set `allow_community_extensions = false` in DuckDB-Wasm; added 250 MB single-file import cap; enforced `files/<safe>.bin` backup path validation.
- **Vercel, Metadata & Hackathon Docs** (`vercel.json`, `src/app/icon.svg`, `src/app/layout.tsx`, `README.md`, `docs/DEMO.md`, `docs/SUBMISSION.md`): Added security/WASM headers, favicon, SEO/OpenGraph metadata, setup/privacy/benchmark README, 3-minute demo script, and submission brief with complete AI-tool disclosures.
- **Verification**:
  - `npm audit`: `found 0 vulnerabilities`.
  - `npm run lint` and `npm run build`: Passed (15 static outputs).
  - **Microsoft Edge**: `test:import`, `--bi`, `--delivery`, `--security`, and `--model` (real WebGPU `SmolLM2-360M-Instruct-q4f32_1-MLC` inference) all passed with external requests blocked (except opted-in model download during `--model`).
  - **Playwright Chromium (`chromium-1248`)**: `test:import`, `--bi`, `--delivery`, and `--security` all passed with external requests blocked.
  - **Benchmarks (`--bench`, Edge)**: 10K rows (inspect 2,477 ms, sort 239 ms, analytics 2,487 ms, Parquet 512 ms); 100K rows (inspect 2,738 ms, sort 232 ms, analytics 2,451 ms, Parquet 445 ms); 1M rows (inspect 8,938 ms, sort 235 ms, analytics 4,989 ms, Parquet 864 ms).

## Phase 1 Milestone 1 — Shared Catalog v3, Navigation & Import Studio Upgrades *(Verified)*

- **Shared Architecture & Navigation** (`docs/PHASE1.md`, `src/lib/data/types.ts`, `src/lib/data/catalog.ts`, `src/lib/data/backup.ts`, `src/app/workspace/modules.ts`, `src/app/workspace/[module]/page.tsx`, `src/app/workspace/datasets.tsx`): Upgraded IndexedDB `cleanlytics-data` schema to v3 (preserving v1/v2 migration paths) with `Project.importHistory`, `Project.importTemplates`, `Project.pipelines`, `Project.models`, and dataset metadata (`fingerprint`, `workbookName`, `description`, `qualityRules`, `cachedProfile`, `isDerived`, `dependsOn`, `rootOriginalId`); added `editProject` and `replaceDatasetFile` catalog helpers; registered `data-profiling`, `transform-data`, and `data-model` lazy workspace routes in logical workflow order with starter placeholders (`data-profiling.tsx`, `transform-data.tsx`, `data-model.tsx`).
- **Import Studio Upgrades** (`src/lib/data/import-parsers.ts`, `src/lib/data/engine.ts`, `src/app/workspace/import-data.tsx`, `public/samples/retail-project/*`): Added SHA-256 duplicate file fingerprint detection (`computeFileFingerprint`) with open/replace actions, `webkitdirectory` folder picker with fallback message, `.zip` archive extraction (`extractZipDatasetFiles` with 512 MB cap & path-traversal rejection), nested JSON flattening (`flattenJsonToCsvBytes` supporting `stringify` and `expand` array modes), editable extracted PDF table cells prior to import, saved import templates, Recent Imports panel, Replace Source workflow with schema compatibility diagnostics (`checkSchemaCompatibility`), and a one-click 4-file Multi-Table Retail Project (`January_Sales.xlsx`, `February_Sales.xlsx`, `Customers.xlsx`, `Products.csv`).
- **Verification**: `npm run lint`, `npm run build` (18 static outputs), `npm run test:import`, `--import-all` (including nested JSON expand, template, fingerprint duplicate, replace source, ZIP archive, and multi-table retail project), `--upgrade`, `--bi`, `--delivery`, and `--security` all passed in headless Edge with external requests blocked.

## Phase 1 Milestone 2 — Data Preview / Data Explorer Upgrades *(Verified)*

- **Explorer & Filtering Engine** (`src/lib/data/engine.ts`, `src/lib/data/preview-ops.ts`, `src/app/workspace/data-preview.tsx`, `src/app/workspace/workspace.css`): Extended `PageOptions` and `previewSource` with validated `AND`/`OR` multi-filter rules and numeric/date range filters reflected seamlessly in both pagination and `ExportControls`; tracked underlying `rowid` safely (avoiding collisions with literal `rowid` columns); added dataset/worksheet switcher, version history switcher, Raw vs Cleaned side-by-side comparison panel, `+ Add Data`, and `Continue to Data Profiling` links.
- **Interactive Grid Features & Safe Versioning**: Added inline column missing-% / frequency mini-bars (`loadColumnMiniProfiles`), cell/row/column selection with clipboard TSV/text copy, Row Detail Inspector drawer, freeze top rows, fullscreen mode, conditional formatting rules & missing/whitespace highlights, and non-destructive staged cell editing & Find/Replace with mandatory before/after diff preview committing new immutable Parquet versions via `Dataset.step`.
- **Verification** (`tests/phase1-preview.mjs`, `tests/import.mjs`): `npm run lint`, `npm run build` (18 static outputs), `npm run test:import -- --phase1-preview`, `npm run test:import`, and `npm run test:import -- --upgrade` passed in headless Edge with external requests blocked.

## Phase 1 Milestone 3 — Data Profiling

OpenAI Codex resumed the existing profiler draft. `computeDeepProfile` runs a local audit and caches the result per source version. The profiler displays column distributions, key candidates, type exceptions, IQR fences and bounded fuzzy candidates. Pattern-based sensitive-data flags are advisory. Quality rules can inspect matching records. Selected recommendations reach Cleaning Studio through browser session storage so field names and example values stay out of navigation URLs.

The Edge `--phase1-profiling` suite passed with external requests blocked, including exact duplicate inspection, rule persistence, opt-in selection and the 375px dark layout.

## Phase 1 Milestones 4–6 — Cleaning, transformation and modeling

- Cleaning Studio adds ordered and statistical fills, conditional replacements, configurable fuzzy resolution, locale-aware normalization, masking, pseudonyms and threshold-based outlier review. Batch recipes replay the cleaning compiler against each preceding step. Each confirmation saves a Parquet version. The source remains available through version history.
- Transform Data supports structured formulas, multi-step reshaping, multi-source mapped append, composite joins and lookup. `runPipeline` checks the intermediate schemas, reports join diagnostics, previews the result and records source lineage. Refresh checks source versions before writing the output and invalidating its profile.
- Data Model persists a draggable relationship canvas, composite keys, roles, measures and filter directions. The query planner groups measures through validated lookup paths. The date-table generator includes leap days.
- Headless Edge covered baseline import/cleaning and restart, advanced imports, BI, delivery, upgrade, security and profiling. Edge and Chromium exercised the retail append/model workflow, ordered employee fills and finance running totals. `tests/phase1-operations.mjs` covers seven join modes, mapped append, window calculations, pivot/unpivot/transpose, masking and fuzzy resolution. The preview regression waits for the new version to become active before reloading.
- Edge benchmark from this run (milliseconds):

| Rows | Import inspection | Commit and preview | Sort | Analytics | Parquet export |
|---:|---:|---:|---:|---:|---:|
| 10,000 | 4,030 | 430 | 343 | 3,832 | 796 |
| 100,000 | 3,470 | 427 | 237 | 2,996 | 421 |
| 1,000,000 | 9,553 | 2,031 | 848 | 5,035 | 1,074 |

The benchmarks measure the existing import, grid, analytics and export workflow. Fuzzy comparisons use a bounded 400-record sample. Model aggregates require an unambiguous active path and reject many-to-many multiplication. OpenAI Codex used the repository's existing DuckDB-Wasm, IndexedDB, ECharts and Playwright tooling.

Final checks passed ESLint and the 18-output production build. The final Edge run passed all four Phase 1 suites. The retail workflow also passed in installed Chromium revision 1248, including toggling relationships, filtering a measure, checking persisted card coordinates, rejecting an incompatible replacement source and confirming a compatible refresh.

## Module 7 P0 — Analytics overview and exploration

The Analytics route now provides automatic typed KPIs, configurable descriptive statistics, grouped exploration, time series, comparisons and deterministic insights. Group totals and contribution denominators use all filtered groups. Leading and trailing partial date periods are identified, and a zero baseline yields an undefined percentage difference. Named configurations persist per dataset in IndexedDB. OpenAI Codex reused DuckDB-Wasm, ECharts, the local catalog and Dashboard Builder.

The Edge `--module7-core` fixture passed with external requests blocked. It verified weighted statistics, grouped totals, drill-down, missing periods and growth, zero baselines, CSV export and reopening saved configurations.

## Module 7 P1 — Business templates, statistics and related tables

Ten business templates suggest typed mappings and require user confirmation. Unavailable metrics identify the missing inputs. The statistical worker provides correlation matrices, regressions, hypothesis tests, normality diagnostics and effect estimates. Model analytics uses the Phase 1 planner for fact measures, dimension drill-down and relationship-aware filters, with an explicit ambiguity check.

Offline Edge tests `--module7-business`, `--module7-statistics` and `--module7-model` passed. The business suite verified one known metric for each sample domain, period comparisons and saved mappings. The statistical suite checked pairwise samples, a constant column, scatter and a known t-test. The model fixture checked fact totals, drill-down, measure persistence and ambiguity rejection.

## Module 7 P2 — Forecasting, scenarios and specialized methods

Local forecast and cluster workers use bounded inputs and cancellation. Forecasting compares four methods on chronological holdout data. What-if scenarios persist named assumptions and support sensitivity, target search and break-even calculations. Advanced exploration includes Pareto and ABC, RFM, cohort and retention, ordered funnels, baskets and association rules, segmentation, K-means, anomaly flags, contribution, ranking, variance and pivot.

The Edge advanced-technique fixture passed after separating the cohort calendar grid from its active-customer join. The forecast and scenario fixture passed in Edge and Chromium, including saved settings and reachable and unreachable goals. Eighteen deterministic Node tests passed for statistical calculations, forecasts, scenarios and seeded clustering.

### Module 7 production verification

The production build generated 18 static outputs. ESLint exited successfully with the existing ref-cleanup warning in `datasets.tsx`. The dependency audit reported zero vulnerabilities. The Analytics route returned HTTP 200 on localhost:3000.

The Edge benchmark passed at 10K, 100K and 1M rows. At 1M rows, the automatic overview loaded in 17,722 ms, grouped analysis took 2,157 ms and the monthly timeline took 1,498 ms while other verification suites were running. See `docs/MODULE7.md` for the table, calculation limits and reproduction commands.

All six Module 7 suites, the four Phase 1 suites, BI and upgrade passed in Edge and Chromium revision 1248. Edge also passed security and delivery. Browser regressions ran with external network requests blocked.

## Module 7 persistence and acceptance follow-up

Advanced techniques now save named field mappings, method parameters and filters in IndexedDB. Named analyses also restore grouped presentation, descriptive percentile and weight, dataset comparison baselines and related-table selections. Group selections can cross-filter peer analytics views. Time-series insights show the groups behind large additive changes and year-over-year comparisons reject unequal date spans. The DatasetProvider ref cleanup keeps the existing refresh ordering guard and now passes ESLint without warnings.

`npm run lint` and the 18-output production build passed. Edge and Chromium passed `--module7-technique-persistence`, `--module7-core` and `--module7-model` with external requests blocked. The restart test closed and relaunched the same persistent browser profile and verified settings, filters, recalculated results and cleaning-version isolation. Edge also passed the full advanced techniques fixture. Edge also passed `--phase1-workflow` after synchronizing the drag assertion with the existing position save, then verifying the exact position after reload.

## Module 8 P0 — SQL Studio foundation

CodeMirror, the project schema explorer, nested read-only DuckDB validation and the bounded results workspace extend the existing SQL route. The Edge Studio and BI fixtures passed, along with the production build and lint. See `docs/MODULE8.md` for the continued acceptance checklist.

## Module 8 P1–P2 — SQL Studio workbench and local analysis

SQL Studio adds independent IndexedDB-backed drafts, typed DuckDB binding, a visual query builder, query plans, result charts, and explicitly confirmed Parquet snapshots. Saved application views expand into validated read-only CTEs. Comparison checks schemas and bounded result previews. SQL learning verifies real query outputs and business templates require explicit field mapping.

Edge and Playwright Chromium passed the core, workbench and advanced fixtures against the 18-route production build with external network requests blocked. Edge verified 10K, 100K and 1M-row aggregation and cancellation recovery. All four Phase 1 suites, all six Module 7 suites and the persistence, BI, upgrade, security and delivery regressions passed in Edge. A dedicated recovery test passed in Edge and Chromium after a local worker startup failure. The final production build returned HTTP 200 on localhost:3000. See MODULE8.md for timings, verification commands and SQL limits.

## Module 9 P0–P2 — Professional Data Visualization Studio *(Verified)*

- **Studio Architecture & Config Persistence** (`src/app/workspace/modules.ts`, `src/app/workspace/[module]/page.tsx`, `src/app/workspace/visualization-studio.tsx`, `src/app/workspace/visualization-surface.tsx`, `src/app/workspace/visualization-fields.tsx`, `src/app/workspace/visualization-format.tsx`, `src/app/workspace/visualization-library.tsx`, `src/app/workspace/visualization-canvas.tsx`, `src/app/workspace/visualization-peer.tsx`, `src/app/workspace/visualization.css`, `src/lib/data/catalog.ts`, `src/lib/data/backup.ts`): Added `/workspace/data-visualization` route with 3-panel Studio layout, project visualization library (`Project.visualizations` with drafts, saved items, folders/tags/favorites, version history, templates, custom themes, undo/redo, strict Zod schema validation, and backup/restore ID remapping).
- **24 Chart Types, Queries, Calculations & Exports** (`src/lib/data/visualization-config.ts`, `src/lib/data/visualization-query.ts`, `src/lib/data/visualization-source.ts`, `src/lib/data/visualization-option.ts`, `src/lib/data/visualization-reference.ts`, `src/lib/data/visualization-export.ts`, `src/lib/data/chart-renderer.ts`, `src/app/workspace/pinned-visualization.tsx`, `src/app/workspace/dashboard-builder.tsx`, `src/lib/data/board-types.ts`, `src/app/workspace/chart.tsx`): Implemented 24 chart types + variants, drag-and-drop typed zones, 11 aggregations, `Other` remainder grouping, period hierarchies & chronological downsampling, conditional color rules, overlays & forecast intervals, AND/OR chart & workspace filters, linked peer cross-filtering, drill-down, version switching, integrations with Data Model measures, saved SQL, and Module 7 outputs (preserving integer precision cleanly), 6 client-side exports (`png`, `jpeg`, `svg`, `pdf`, `csv`, `json`), and independent/linked Dashboard Builder pins.
- **Verification** (`tests/module9-*.mjs`, `tests/benchmark.mjs`, `docs/MODULE9.md`):
  - `npm run lint`, `npm run build` (19 static outputs), `localhost:3000/workspace/data-visualization` (`HTTP 200`), and `npm audit` (0 vulnerabilities after compatible `cross-spawn@7.1.2` update via `npm audit fix` without `--force`) passed.
  - **Microsoft Edge (offline)**: `--module9-core`, `--module9-charts` (including independent & live linked Dashboard pins), `--module9-calculations`, `--module9-sources`, `--module9-recovery`, `--bench9` (10K: 1,776 ms query / 2,506 ms first chart; 100K: 1,959 ms query / 2,497 ms first chart; 1M: 3,652 ms query / 4,115 ms first chart), all Phase 1 suites (`--phase1-preview`, `--phase1-profiling`, `--phase1-operations`, `--phase1-workflow`), all Module 7 suites (`--module7-core`, `--module7-business`, `--module7-model`, `--module7-statistics`, `--module7-advanced`, `--module7-techniques`), all Module 8 suites (`--module8-studio`, `--module8-workbench`, `--module8-advanced`, `--module8-worker`), `test:import`, `--bi`, `--delivery`, `--security`, and `--upgrade` all passed.
  - **Playwright Chromium (`chromium-1248`, offline)**: All five `--module9-*` suites passed.

## Module 10 P0–P2 — Professional Dashboard Builder *(Verified)*

- **Designer, Widgets & Responsive Workspace** (`src/app/workspace/dashboard-builder.tsx`, `src/app/workspace/dashboard-grid.tsx`, `src/app/workspace/dashboard-widgets.tsx`, `src/app/workspace/dashboard-panels.tsx`, `src/app/workspace/dashboard.css`): Upgraded `/workspace/dashboard-builder` using Gridstack.js (`desktop`/`tablet`/`mobile` breakpoints, locking, z-order layering, alignment guides, multi-select, grouping, undo/redo, copy/paste, keyboard shortcuts, format painter, collapsible Selection panel, Auto-tidy layout) and 13 widget types (all 24 Module 9 charts + variants, enhanced KPI cards with comparisons & targets, pivot tables, synced slicers, sanitized text & local image cards, shapes, navigation buttons, live auto-insights, sparklines, progress bars, and what-if scenario controls).
- **Dashboard Engine, Multi-Page, Templates, Governance & Exports** (`src/lib/data/board-types.ts`, `src/lib/data/dashboard-schema.ts`, `src/lib/data/boards.ts`, `src/lib/data/dashboard-engine.ts`, `src/lib/data/dashboard-export.ts`, `src/lib/data/catalog.ts`, `src/lib/data/backup.ts`): Added multi-page dashboards, synchronized slicers, nested AND/OR filters, reusable Brand Kits, deterministic Smart Dashboard Generator with preview/confirmation, 10 field-mapped business templates (`Sales`, `Finance`, `HR`, `Marketing`, `E-commerce`, `Education`, `Healthcare`, `Inventory`, `Supply Chain`, `Customer Analytics`), bookmarks, storytelling mode, comparison mode, read-only snapshots, version history, freshness/staleness detection, Performance Analyzer, Diagnostic Inspector, validated Data Model calculated measures with table/field selection, strict Zod Portable JSON import/export, PNG/multi-page PDF local exports, and ZIP backup/restore ID remapping.
- **Verification** (`tests/module10-core.mjs`, `tests/module10-advanced.mjs`, `tests/benchmark.mjs`, `docs/MODULE10.md`):
  - `npm run lint`, `npm run build` (19 static/SSG outputs), and `npm audit` (`0` vulnerabilities) passed.
  - **Microsoft Edge (offline, `external === []`)**: `--module10-core` (including 1280px desktop, 768px tablet, and 390px dark mobile visual verification), `--module10-advanced` (multi-page, synced slicers, Smart Generator, Finance template mapping, bookmarks/story, snapshots/history, inspector/perf, malicious JSON rejection, PNG/PDF/Portable JSON roundtrip, Brand Kits, Data Model calculated measures, project isolation, ZIP backup/restore), `--bench10` (`10K`: `2166 ms` load / `93 ms` filter; `100K`: `2522 ms` load / `95 ms` filter; `1M`: `4185 ms` load / `139 ms` filter), plus all 25 existing regression suites (`test:import`, `--phase1-*`, `--bi`, `--upgrade`, `--delivery`, `--security`, `--module7-*`, `--module8-*`, `--module9-*`) passed.
  - **Playwright Chromium (`chromium-1248`, offline, `external === []`)**: `--module10-core` and `--module10-advanced` passed.

## Module 11 P0–P2 — AI Assistant *(Verified)*

- **Conversational Studio, Multi-Thread History & Localization** (`src/app/workspace/assistant.tsx`, `src/app/workspace/assistant-panels.tsx`, `src/app/workspace/assistant.css`, `src/lib/data/assistant-domains.ts`): Upgraded `/workspace/smart-assistant` with persistent multi-thread conversations (`Project.assistantConversations` + `assistantActiveThreads`, synced to `Dataset.conversation`), create/rename/search/switch/delete chat, copy/regenerate/delete message, compact rolling summary, configurable context limits, 10 dynamic domain question libraries, and English/Hindi/Bilingual support.
- **Analytical Engine, Cross-Module Saves, WebLLM & Safety** (`src/lib/data/assistant.ts`, `src/lib/data/assistant-schema.ts`, `src/lib/data/model.worker.ts`, `src/lib/data/catalog.ts`, `src/lib/data/backup.ts`): Integrated Module 7 forecasting & Pareto/K-means/correlation (`does NOT establish causation` guard), Data Model calculated measure queries, Module 8 saved SQL, Module 9 chart library saves, Module 10 Smart Dashboard & `compileMeasureExpr` formula proposals, non-destructive cleaning previews (`review()` -> confirmed `inspectWithMeta()` + `snapshot()` Parquet save), WebLLM streaming/cache telemetry with automatic GPU fallback, and strict Zod + prompt-injection guards across backup/restore remapping.
- **Verification** (`tests/module11-core.mjs`, `tests/module11-analytics.mjs`, `tests/module11-safety.mjs`, `docs/MODULE11.md`):
  - `npm run lint`, `npm run build` (19 static/SSG outputs), and `npm audit` (`0` vulnerabilities) passed.
  - **Microsoft Edge (offline, `external === []`)**: `--module11-core`, `--module11-analytics`, `--module11-safety`, `--delivery`, `--security`, and `--upgrade` passed (desktop `1280×800` & dark mobile `390×844` screenshots verified).
  - **Playwright Chromium (`chromium-1248`, offline, `external === []`)**: `--module11-core`, `--module11-analytics`, and `--module11-safety` passed.

## Module 12 P0–P2 — Reports & Export *(Verified)*

- **Multi-Page Report Designer, Templates & Formatting** (`src/app/workspace/reports.tsx`, `src/app/workspace/report-panels.tsx`, `src/app/workspace/reports.css`, `src/lib/data/reports.ts`, `src/lib/data/report-schema.ts`): Upgraded `/workspace/reports` with multi-page tabs, drag-and-drop/pointer reordering, width/alignment/page-break settings, cover/TOC/executive-summary/methodology/audit/conclusion blocks, dynamic tokens (`{dataset}`, `{rows}`, `{date}`, `{version}`), linked imports across Modules 7–10 with Refresh, Auto-Report generation (`Executive`, `Quality Audit`, `Statistical`, `Comparative`, `From Dashboard`), 10 field-mapped domain templates, Undo/Redo, draft autosave recovery, Brand Kits/logos, Library (search/favorite/folder/tags/duplicate/delete), and timestamped Version Snapshots.
- **Multi-Format Exports & Portability** (`src/lib/data/pdf.ts`, `src/lib/data/xlsx.ts`, `src/lib/data/report-export.ts`, `src/app/workspace/export-controls.tsx`, `src/lib/data/catalog.ts`, `src/lib/data/backup.ts`): Added configurable multi-page PDF export (A4/Letter/Custom sizes, Portrait/Landscape, margins, quality, selected pages, repeated headers), multi-worksheet Excel `.xlsx` export with frozen header panes & auto-filters, Report PNG & Chart PNG/JPEG/SVG exports, scoped CSV/TSV/JSON/Parquet/XLSX exports (custom filename, selected columns & row ranges), strict Zod Portable Report JSON export/import, and full project ZIP backup/restore across all 12 modules.
- **Verification** (`tests/module12-core.mjs`, `tests/module12-templates.mjs`, `tests/module12-exports.mjs`, `tests/benchmark.mjs`, `docs/MODULE12.md`):
  - `npm run lint`, `npm run build` (19 static/SSG outputs), and `npm audit` (`0` vulnerabilities) passed.
  - **Microsoft Edge (offline, `external === []`)**: All 33 suites passed (`test:import`, `--phase1-*`, `--bi`, `--upgrade`, `--delivery`, `--security`, `--module7-*`, `--module8-*`, `--module9-*`, `--module10-*`, `--module11-*`, `--module12-*`) plus `--bench12` (`10K`: `2952 ms` gen / `452 ms` PDF; `100K`: `4401 ms` gen / `369 ms` PDF; `1M`: `18340 ms` gen / `350 ms` PDF).
  - **Playwright Chromium (`chromium-1248`, offline, `external === []`)**: `--module12-core`, `--module12-templates`, and `--module12-exports` passed; desktop/tablet/dark-mobile screenshots verified cleanly.

## UI redesign

OpenAI Codex implemented a shared light/dark design system, compact workspace navigation, native workspace dialogs, updated data surfaces and an original landing page using the public Stacks Inference preview as a visual reference. ECharts options and exports share typography, palette and axis treatments. The redesign uses the existing React, Next.js, DuckDB-Wasm, ECharts, Gridstack, CodeMirror and browser storage tooling.

Edge verified the 16-page empty and populated route matrix at three widths in both themes, inspected nested workflows and exercised all Visualization Studio chart kinds and nine variants. The 33 offline functional suites passed across production verification runs, including affected dialog and snapshot reruns. Dashboard and Report benchmarks passed through 1M rows. See [REDESIGN.md](REDESIGN.md) for coverage, timings and limits.

## Visual Redesign V2 *(Verified)*

- **Typography, Brand & Iconography** (`src/app/layout.tsx`, `src/app/icon.svg`, `src/components/brand.tsx`, `src/components/icon.tsx`, `src/app/workspace/modules.ts`, `src/app/workspace/glyph.tsx`): Adopted `Geist` (`--font-sans`) and `Geist_Mono` (`--font-mono`) with tabular numbers; removed the bar-chart logo mark throughout in favor of a crisp text-only `AnalysisLab` wordmark (`Brand`) and `"C"` monogram favicon (`icon.svg`); replaced all UI icons with a cohesive `1.6px` geometric outline stroke icon family; grouped sidebar navigation under clean uppercase category headers (`OVERVIEW`, `PREPARE DATA`, `ANALYZE`, `PUBLISH & SHARE`, `PREFERENCES`).
- **Warm Stone / Obsidian Surface System, Controls & ECharts Design System** (`src/app/globals.css`, `src/app/workspace/workspace.css`, `src/lib/data/chart-theme.ts`, `src/lib/data/chart-option.ts`, `src/lib/data/visualization-option.ts`, `src/app/workspace/dashboard-panels.tsx`, `src/app/workspace/dashboard-widgets.tsx`): Updated light (`#fafaf9` / `#ffffff` / `#f5f4f2`) and obsidian dark (`#0f0e0c` / `#141414` / `#1f1f1f`) tokens, monochrome primary CTAs, emerald local-privacy badges, inset rounded `.ws-sheet` workspace frame (`scroll-padding-top: 76px`), custom-styled checkboxes/radios/range sliders/selects/segmented pills/skeleton loaders/modals (`workspace-dialog.tsx`), `<ExportControls>` card (`export-controls.tsx`), and shared ECharts styling (`["#5b92dd", "#ff4700", "#47a8a2", "#9179d6", "#dca84f", "#12b76a"]`, borderless dashed-horizontal gridlines, rounded bar/column corners, segmented rounded donuts, smooth lines, non-overlapping category Y-axis `nameGap`).
- **All 16 Interfaces Redesigned** (`src/components/landing.tsx`, `src/components/dashboard-preview.tsx`, `src/app/workspace/views.tsx`, `projects.tsx`, `import-data.tsx`, `data-preview.tsx`, `data-profiling.tsx`, `cleaning-studio.tsx`, `transform-data.tsx`, `data-model.tsx`, `analytics.tsx`, `sql-editor.tsx`, `visualization-studio.tsx`, `visualization.css`, `dashboard-builder.tsx`, `dashboard.css`, `assistant.tsx`, `assistant.css`, `reports.tsx`, `reports.css`, `settings.tsx`): Rebuilt Landing Page, Overview (KPI cards, live DuckDB schema chart & sample records table), and all 14 workspace modules + 4 module CSS sheets cleanly while preserving every local invariant, Chart/Brand Kit compatibility, and aria selector.
- **Verification (after final edit)**:
  - `npm run lint` (`eslint .`), `npm run build` (`19` static/SSG outputs), and `npm audit` (`found 0 vulnerabilities`) passed.
  - Playwright Chromium (`chromium-1248`) 16-interface visual QA across desktop (`1440×900` light & dark), tablet (`768×1024`), and mobile (`390×844`) reported `OVERFLOWS: []`, plus targeted post-polish screenshot inspection across Data Model, Data Visualization, Dashboard Builder, and Smart Assistant.
  - All 32 offline Edge E2E regression suites (`test:import`, `--bi`, `--upgrade`, `--delivery`, `--security`, `--phase1-preview`, `--phase1-profiling`, `--phase1-operations`, `--phase1-workflow`, `--module7-core`, `--module7-business`, `--module7-model`, `--module7-statistics`, `--module7-advanced`, `--module7-techniques`, `--module8-studio`, `--module8-workbench`, `--module8-advanced`, `--module8-worker`, `--module9-core`, `--module9-charts`, `--module9-calculations`, `--module9-sources`, `--module9-recovery`, `--module10-core`, `--module10-advanced`, `--module11-core`, `--module11-analytics`, `--module11-safety`, `--module12-core`, `--module12-templates`, `--module12-exports`) passed with `TOTAL_FAILED=0` and external network requests blocked.

## UI finishing pass

OpenAI Codex refined the existing warm stone and obsidian design. Shared spacing and control tokens align the landing page and workspace. The sidebar keeps Settings visible in its footer, and the mobile drawer retains keyboard dismissal and focus restoration. Module-specific onboarding uses the shared empty state. Overview keeps a single set of import and sample actions, Projects separates management from backup, Import tabs support arrow keys, and Settings groups storage metrics and destructive actions.

Edge screenshot inspection covered the landing page and all 15 workspace pages at 1366 × 900, 768 × 1024 and 390 × 844, in both themes, with empty and guided-retail workspaces. The 192-state scan found no page-level horizontal overflow, unnamed visible controls, uncaught browser exceptions or external requests. The visual follow-up tightened the mobile preview and theme toggle, the Overview chart height and the Settings metric grid.

The production build generated 19 outputs and ESLint passed. Edge passed the final keyboard smoke check at 320px and six offline suites run serially against the production server: `--delivery`, `--security`, `--phase1-preview`, `--module8-studio`, `--module9-core`, and `--module10-core`. File-staging checks timed out during the concurrent run while the full screenshot matrix was active. The isolated import and serial suite runs passed. The final 60-state screenshot confirmation covered Landing, Overview, Projects, Import Data, and Settings. It reported no layout flags or browser faults.

## Landing Page Persuade Refinement (`/`)

- **Scope & Isolation** (`src/app/page.tsx`, `src/components/landing.tsx`, `src/components/landing.css`, `src/components/dashboard-preview.tsx`): Redesigned `/` exclusively using isolated `.lp-*` styling imported only by `landing.tsx`, leaving shared workspace tokens (`globals.css`), modules, and prior uncommitted workspace refinements intact.
- **Hierarchy & Persuade Composition**: Removed navbar `"Workspace"` badge (`Launch App` CTA + text-only `AnalysisLab` wordmark), deleted all kicker eyebrows, established a single primary hero CTA (`Start Analyzing`) with secondary link (`Import a local file`), rebuilt `DashboardPreview` as a flat hairline-divided workspace sheet (`Retail_Sales_FY26.csv`), structured import/export format tags beneath the fold, replaced repetitive feature cards with asymmetric spotlight capabilities + compact 4-column ledger, connected the 4-stage `Import → Clean → Analyze → Share` pipeline rail, added a dark contrast Privacy architecture ledger, and expanded the footer into a structured multi-column index.
- **Verification**:
  - `npm run lint` (`eslint .`) and `npm run build` (`19` static/SSG outputs) passed.
  - Playwright Chromium (`chromium-1248`) verified `/` across desktop (`1440×900`), tablet (`768×1024`), and mobile (`390×844`) in both Light and Dark themes (`overflow: false` on all 6 states, `hasWorkspaceBadge: false`, `consoleErrors: []`, `pageErrors: []`).
  - `impeccable detect --json http://127.0.0.1:3000` resolved all structural, contrast, line-length, straggler, nested-card, and undersized-text findings (only `overused-font: geist` remains from shared root typography preserved out of scope).
  - Targeted `npm run test:import` (`TEST_URL=http://127.0.0.1:3000`) passed completely in offline Edge; production server kept running at `http://127.0.0.1:3000`.

## Application-wide homepage alignment (2026-12-06)

OpenAI Codex used Impeccable's extraction and visual review guidance to align the workspace with the existing homepage. Shared CSS tokens supply light and dark surfaces, type, spacing, borders, radii, and elevation. The workspace uses a hairline header and navigation rail, a shared summary ledger, accessible keyboard focus, consistent controls and table treatments, and semantic feedback. ECharts and local image exports resolve the same font as the UI. Explicit chart and dashboard customization still takes precedence. Dataset contracts, storage formats, and browser-local computation did not change.

Edge visual review covered 186 primary route states with light and dark themes, three viewport sizes, and both empty and retail-loaded workspaces. The six homepage screenshots matched the pre-change images pixel for pixel. The route scan found no horizontal page overflow, unnamed visible buttons or selectors, uncaught page errors, or external requests. A separate 320px check covered mobile navigation, destructive confirmation, focus restoration, and persisted theme. See [REDESIGN.md](REDESIGN.md) for the coverage and limits.

`npm run lint` and `npm run build` passed on the final changes. Next.js emitted 19 static or statically generated outputs. Fifteen offline Edge suites passed against the production server at `http://localhost:3000`: import, all four Phase 1 suites, `--module7-core`, `--module8-studio`, `--module9-core`, `--module9-charts`, `--module10-core`, `--module10-advanced`, `--module11-core`, `--module12-core`, `--module12-exports`, and `--delivery`. Dashboard, Assistant, and Reports workflow captures supplemented the route matrix.

## Guided workspace and beginner workflow (2026-12-07)

OpenAI Codex used Impeccable to refine the existing workspace while preserving the approved homepage. The shared shell adds theme-aware pickers, search for long project and dataset lists, visible header arrows with truncation, and a persisted Beginner/Advanced guidance setting. The guided path connects import, quality review, optional cleaning and transformation, analytics, visualization, dashboards, and export. Projects use name dialogs, SQL puts the editor ahead of secondary controls, Analytics puts computed results ahead of setup, and Reports pairs the preview with an inspector. Storage, computation, validation, and saved records continue to use the existing browser-local engine.

The six-width Edge audit captured 372 states with empty and populated workspaces in both themes. The final 78-state confirmation and the 320px keyboard smoke check passed. Twelve homepage comparisons kept the same layout. Seven matched pixel for pixel, and the remaining differences affected less than 0.013% of pixels per capture. ESLint and the production build passed. Impeccable returned no changed-source findings and retained only the Geist advisory on Overview.

Offline verification across builds passed 20 distinct Edge suites and 10 Playwright Chromium suites. Both browsers passed the new `--workspace-ux` suite on the final build. It imports sample data, follows the guide, creates a dashboard, verifies the report's computed dataset summary, exports a PDF, and exercises project search, action menu dismissal, and preference persistence. The Edge and Chromium runs also verified Phase 1 workflows, Analysis, SQL, Visualization, Dashboard Builder, Assistant, Reports, and delivery. Edge covered import, recovery, security, and additional module suites. See [UI-UX.md](UI-UX.md) for supported picker behavior and visual coverage limits.

## Alignment and copy refinement

OpenAI Codex used Impeccable to refine the homepage and shared workspace within the existing themes. The homepage uses clearer feature descriptions and action labels, a mobile workflow with markers aligned to each heading, and sticky-header offsets for section links. Reduced-motion mode keeps the nav underline tied to hover or keyboard focus. The workspace header shares the content gutter on wide screens, the Overview puts the primary action first, and both skip links move keyboard focus to the main content.

Lint and the production build passed. The 36-state Edge check covered the homepage, Overview, and Import Data at six viewport widths in both themes. It verified workflow links and skip-link focus with no horizontal page overflow, uncaught browser errors, or external requests. Impeccable returned zero changed-source findings. The `--workspace-ux` and `--security` Edge suites passed against the production server at `http://localhost:3000`.

## 2026-12-07 — Beginner-first workspace

Added the default Beginner experience alongside every existing professional module. Both modes open common local data and saved assets. The new workflow covers workbook sheet selection and resumable previews, goal routing, deterministic data understanding, consent-based cleaning and relationships, ECharts insights, dashboard generation, local questions, and report and workbook exports. IndexedDB version 4 adds a project-scoped upload draft store with no changes to existing stores or records. See [BEGINNER-FIRST.md](BEGINNER-FIRST.md) for coverage, test results and workflow limits.


## 2026-12-07 — Intelligent Workbook Analysis & Minimal UX

- **Intelligent Worksheet Structure Detection (`src/lib/data/workbook-structure.ts`, `src/lib/data/engine.ts`, `src/lib/data/beginner-import.ts`, `src/lib/data/catalog.ts`, `src/lib/data/backup.ts`)**:
  - Added XY-cut 2D worksheet segmentation splitting side-by-side and vertically stacked tables, detecting offset and multi-row/merged group headers, excluding trailing `Total` / summary rows and interior blank spacer rows (with `workbookSummaryNote` disclosures), labeling non-analytical helper/VLOOKUP/note blocks (`defaultSelected: false`), preserving raw sheets/ranges and `{ trim: false }` Excel whitespace, and persisting `workbookImportOptions` for reload/restart recovery.
- **Value-Aware Semantic Intelligence & Plain-Language Analytics (`src/lib/data/beginner-semantics.ts`, `src/lib/data/beginner-analysis.ts`, `src/lib/data/beginner-question.ts`)**:
  - Combined header cues with sampled cell-value signals (`buildSignalsFromSample`) across all 30 domains (expanded `HR` support for `joining date`, `department`, `designation`, `emp id`, `salary`, `payroll`), excluded identifiers, person names, and `column_*` placeholder labels from KPI totals/means/frequency bars, added multi-fix plain-language quality checks (duplicates, whitespace, capitalization casing, text currency/numbers/dates, empty columns, explicit decision choices for missing/outlier values), cross-sheet key-stem matching (`Employee ID ↔ Emp_ID`) with multiplication risk checks, definitions/limitations, and HR Q&A.
- **Workbook-First & Minimal Beginner UI (`src/app/workspace/beginner-ui.tsx`, `workspace-shell.tsx`, `projects.tsx`, `beginner-upload.tsx`, `beginner-quality.tsx`, `beginner-connections.tsx`, `beginner-workspace.tsx`, `beginner-results.tsx`, `workspace.css`)**:
  - Added `<WorkbookTabs />`, workflow stage indicators (`<BeginnerStageTrack />`), concise table names in headers/selectors/projects/reports, contextual project actions menu, human-formatted spreadsheet cells in `My Data` (unformatted numeric IDs + raw toggle), and inline dashboard customization while leaving `/` and Advanced Mode untouched.
- **Verified Checks (after final edits, Microsoft Edge / offline browser harness)**:
  - `npm run lint` (`eslint .`, 0 errors, 0 warnings) and `npm run build` (`next build --webpack`, 27 static/SSG outputs) passed.
  - `npm audit` reported `0 vulnerabilities` (after safe `npm audit fix` updated transitive dev dependency `minimatch` `11.0.9 → 11.0.10`).
  - `npm run test:import -- --beginner`, `--beginner-domains`, `--intelligent-workbook`, and `--workspace-ux` passed after the final edit with all external requests blocked; 1440×960, 768×1024, and 390×844 light/dark Edge screenshots were captured and visually inspected. Earlier suites (`npm run test:import`, `--bi`, `--security`, `--upgrade`, `--module11-core`, `--module12-core`) passed on the prior identical build (`Order ID` display-only formatting update followed). See [INTELLIGENT-WORKBOOK.md](INTELLIGENT-WORKBOOK.md) for coverage and browser limits.


## 2026-12-07 — Simplified Beginner Workflow & Real-World Workbook Acceptance

- **Reusable Derived-Metric & Multi-Table Engine (`src/lib/data/workbook-analytics.ts`, `src/lib/data/profiling.ts`, `src/lib/data/import-parsers.ts`, `src/lib/data/cleaning.ts`, `src/lib/data/beginner-analysis.ts`)**:
  - Added semantic multi-table business analytics (`computeWorkbookAnalysis`, `proposeWorkbookImprovements`, `buildWorkbookBoard`, `buildWorkbookReport`) computing Net Sales (`Qty × Price − Discount`), COGS, Gross Profit, Operating Expenses over validated reporting periods, Operating Result, Payment Status breakdowns, Category/Channel/Product breakdowns, and independent Inventory snapshots without hardcoding test inputs.
  - Fixed sequential-ID/date false fuzzy-duplicate matching (`fuzzyParts` in `profiling.ts`), normalized pure midnight Excel `Date` cells to `YYYY-MM-DD` (`rowsToCsvBytes`), added `auto` multi-format date conversion (`Standardize date` supporting ISO, month-name, and slash text dates), fixed table alias scoping in `inspectConnectionSafety`, pruned triangular cycle candidates via spanning forest, and added `nullLabel` support on `ResultTable`.
- **5-Link Beginner Sidebar & Four-Screen Continuous Workflow (`src/app/workspace/beginner-pages.ts`, `workspace-shell.tsx`, `beginner-ui.tsx`, `beginner-upload.tsx`, `beginner-results.tsx`, `beginner-workspace.tsx`, `projects.tsx`, `workspace.css`)**:
  - Reduced Beginner sidebar to **5 items total** (`Home`, `My Projects`, `New Analysis`, `Ask Questions`, `Settings`), streamlined header pickers on Beginner workflow pages, unified Screens 1–3 (`What would you like to analyze?` → `Your workbook is ready.` → `Review improvements` auto-skipped when unnecessary) into a continuous flow, and unified Screen 4 (`Your Results` with `Overview`, `Cleaned Data`, `Dashboard`, `Report` tabs plus Excel worksheet tabs, version toggles, and multi-sheet `.xlsx` / PDF / CSV exports).
  - Simplified `Home` (unfinished-analysis resume + `New Analysis` CTA) and `My Projects` (grouped under original workbooks without OPFS/byte jargon).
- **Verified Checks (after final edits, offline Microsoft Edge harness)**:
  - `npm run lint` (`0` errors, `0` warnings), `npm run build` (`27` static/SSG outputs), and `npm audit` (`0` vulnerabilities) passed.
  - All `10` offline Playwright Edge suites passed: `--real-workbook` (`tests/fixtures/AnalysisLab_Real_World_Test.xlsx` matching every Answer Key value: `Sales` 241 → 240, `Customers` 40, `Products` 12, `Expenses` 36, `Inventory` 12; Net sales `₹799,098`, Gross profit `₹324,603`, Operating expenses `₹408,450`, Operating result `−₹83,847`, Paid `213` / Pending `27`, Units `702`, Inventory `358` / `1` out of stock / `5` below reorder), `--beginner`, `--beginner-domains`, `--intelligent-workbook`, `--workspace-ux`, `--security`, `--phase1-profiling`, `--bi`, `--upgrade`, and `npm run test:import`.
  - Inspected desktop (`1440×960`) and mobile (`390×844`) Light/Dark screenshots across all 4 screens with zero horizontal overflow. See [BEGINNER-ACCEPTANCE.md](BEGINNER-ACCEPTANCE.md) for the independent audit table and browser limits.


## 2026-12-07 — AnalysisLab Excel & CSV First Reset

- **Product & Route Reset (`src/app/(app)/*`, `src/components/app-shell.tsx`, `src/app/workspace/page.tsx`, `docs/EXCEL-FIRST.md`)**:
  - Created recoverable Git tag `checkpoint/pre-excel-first-reset` before pruning obsolete multi-module BI interfaces (SQL Studio, Smart AI Assistant / `model.worker.ts`, Data Model manual editor, Transformation Studio, Data Profiling, Module 7 Analytics, Manual Visualization/Dashboard/Report builders, Beginner/Advanced toggle, permanent sidebar, and `/workspace/[module]` & `/workspace/beginner/[view]` routes) and uninstalling unused BI dependencies (`@codemirror/*`, `codemirror`, `sql-formatter`, `gridstack`, `@mlc-ai/web-llm`).
  - Kept clean horizontal header (`AnalysisLab | My Files | Theme | Settings`) and 4-stage workflow bar (`Upload → Clean → Preview → Dashboard`) across `/`, `/upload`, `/clean`, `/preview`, `/dashboard`, `/files`, `/settings`, with `/workspace` redirecting cleanly to `/upload` and all IndexedDB/OPFS stores preserved.
- **Upload & Smart Cleaning (`src/lib/data/beginner-import.ts`, `engine.ts`, `import-parsers.ts`, `cleaning.ts`, `beginner-analysis.ts`, `workbook-analytics.ts`, `beginner-upload.tsx`, `beginner-quality.tsx`)**:
  - Restricted `/upload` strictly to `.xlsx` and `.csv`, added `AbortController` progress/cancellation, added quote-aware multiline CSV record parsing (`splitDelimitedRecords`) and `null_padding=true`, added `Drop blank rows`, `Strip invisible characters`, `Clear formula errors`, and `Normalize percentage`, and enforced preselection ONLY for lossless formatting fixes while keeping duplicates, category merges, missing fills, ambiguous dates, outliers, empty rows/columns, and sheet connections opt-in (`Review & Clean`, Undo/Redo, fast `"Your data is ready"` path).
- **Cleaned Data, Dashboard, My Files & Settings (`src/app/workspace/spreadsheet-preview.tsx`, `dashboard-view.tsx`, `my-files.tsx`, `settings.tsx`, `theme.ts`)**:
  - Built full-width Excel-style Cleaned Data spreadsheet (`/preview`) with column letters, sticky headers/row numbers, drag column resize, scroll virtualization, search, inline column filter, cell selection, copy/paste, persisted inline editing, Original vs Cleaned diff highlights, Undo/Redo, version history, and Excel/CSV downloads.
  - Built customizable `/dashboard` showcase with live DuckDB Date/Category filters, Chart style/color/reorder/hide/fullscreen persistence, PDF/PNG/multi-sheet Excel/CSV/Original downloads, `My Files`, and `Simple Settings` (`Light / Dark / System` theme, browser storage stats, `.zip` Backup & Restore, separated `Clear saved data`).
- **Verified Checks (after final edits, offline Microsoft Edge harness)**:
  - `npm run lint` (`0` errors, `0` warnings), `npm run build` (`next build --webpack`), `npm audit --omit=dev` (`0` vulnerabilities), and `impeccable detect --json --changed` (`[]`) passed.
  - `npm run test:import -- --real-workbook` passed across `tests/fixtures/AnalysisLab_Real_World_Test.xlsx` (matching all Answer Key totals, live filter recalculation, inline cell edit persistence, customization persistence, multi-sheet `.xlsx`/PDF/CSV exports, messy CSV edge cases, clean 1-sheet `.xlsx` fast path, and `1440×960` / `768×1024` / `390×844` Light/Dark screenshots) and `npm run test:import -- --bench-excel` completed 10K (`18 ms` preview / `855 ms` dashboard), 100K (`13 ms` / `9.0s`), and 1M (`26 ms` / `78.5s`) rows cleanly. See [EXCEL-FIRST.md](EXCEL-FIRST.md).


## 2026-12-07 — P0 Dataset & Workbook Isolation Fix

- **Root Causes Identified**:
  1. `activeProjectTables()` in `src/lib/data/workbook-analytics.ts` returned every root dataset in the open project rather than scoping strictly to `active`'s uploaded workbook (`workbookName::fingerprint`) or active single CSV/sheet, allowing an earlier workbook or `Sample retail sales.csv` in the same project to override newly uploaded files in `computeWorkbookAnalysis()`.
  2. `BeginnerUpload` (`src/app/workspace/beginner-upload.tsx`) saved new user uploads directly into whichever project happened to be active (including `"Retail Sales Demo"` after `"Try sample data"`), appended new unsubmitted batches to old upload items/drafts, and relied on a stale React `state!.project.id` closure in `datasets.tsx`.
  3. `/clean`, `/preview`, and `/dashboard` keyed child views only by `active.rootOriginalId ?? active.id` without `project.id`, while `MyFiles` rendered datasets for a single active project synchronously before loading full catalog workbooks.
- **Fixes Applied**:
  - Added atomic `saveUploadBatch()` and `listAllCatalogWorkbooks()` in `src/lib/data/catalog.ts` plus `saveUpload()` / `openProjectDataset()` in `src/app/workspace/datasets.tsx` so every new real-file upload gets an isolated clean project (preserving `"Retail Sales Demo"` and earlier projects untouched), sets `preferences.project` and `project.active` cleanly, and avoids stale closures.
  - Scoped `activeProjectTables()` strictly to the active workbook (`workbookName::fingerprint`) or single active root table (`src/lib/data/workbook-analytics.ts`), tagged all sample tables `retailDemo: true` (`src/lib/data/sample-project.ts`), cleared unsubmitted prior items on new file drops while hiding Resume banners on upload errors (`beginner-upload.tsx`), keyed workflow views by `${project?.id}:${active.rootOriginalId ?? active.id}`, guarded `DashboardView` against stale analysis mismatches, and updated `MyFiles` (`my-files.tsx`) to list and switch across all saved workbooks/files cleanly.
- **Verified Checks (after final edits, offline Microsoft Edge harness)**:
  - `npm run lint`, `npm run build`, `npm run test:import -- --dataset-isolation` (Sample data → `AnalysisLab_Real_World_Test.xlsx` → corrupt `.xlsx` error → `HR_Workforce_Pay.csv` → `Marketing_Campaigns.xlsx` → reloads → `My Files` switching → persistent browser restart recovery), and `npm run test:import -- --real-workbook` passed.


## 2026-12-07 — Repository Cleanup & Feature-Oriented Architecture

- **Safety Checkpoint**: Created recoverable Git tag `checkpoint/pre-repo-cleanup` at commit `3e78efc` while preserving all IndexedDB (`cleanlytics-data` v4 stores), OPFS (`cleanlytics-originals`), `localStorage` theme keys, and `/workspace` → `/upload` redirect compatibility.
- **Dead Code & Unsupported Format Removal**:
  - Removed 40 unreachable obsolete BI files (`assistant*.ts`, `boards.ts`, `board-types.ts`, `combine.ts`, `dashboard-*.ts`, `module7-*.ts`, `report-*.ts`, `reports.ts`, `samples.ts`, `select-search.tsx`, `sql-run.ts`, `studio-*.ts`, `visualization-*.ts`, `beginner-question.ts`) and pruned unused legacy BI CSS classes from `src/styles/app.css`.
  - Removed unused dependencies (`@tanstack/react-table`, `pdfjs-dist`) and legacy ODS/XML/PDF/JSON ingestion paths (`src/lib/parsing/import-parsers.ts`, `src/lib/database/engine.ts`), renamed `scripts/duckdb-assets.mjs` → `scripts/prepare-assets.mjs` (removing `public/pdf/` staging), and removed unused `public/samples/*` files beyond `retail-sales.csv` and `retail-messy-demo.csv`.
- **Feature-Oriented Architecture (`src/`)**:
  - Reorganized `src/` into `src/app/`, `src/features/{upload,cleaning,spreadsheet,dashboard,files,settings}/`, `src/components/{landing,layout,ui}/`, `src/providers/dataset-provider.tsx`, `src/hooks/use-async-resource.ts`, `src/lib/{analytics,charts,cleaning,database,exports,parsing,storage,utils}/`, `src/styles/`, and `src/types/data.ts`.
  - Renamed UI modules clearly (`upload-view.tsx`, `cleaning-view.tsx`, `my-files-view.tsx`, `settings-view.tsx`, `file-import.ts`, `semantic-analysis.ts`, `data-analysis.ts`) and split helper/card submodules (`cell-format.ts`, `chart-card.tsx`, `workbook-tabs.tsx`, `page-header.tsx`, `state-notice.tsx`).
- **Consolidated Documentation & Tests**:
  - Consolidated documentation to `README.md`, `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/EXCEL-FIRST.md`, `docs/TESTING.md`, and `docs/PROGRESS.md` (reducing `docs/` from 17 to 4 files).
  - Reorganized tests into `tests/unit/parsing.test.mjs`, `tests/integration/{security-and-backup,intelligent-workbook}.mjs`, `tests/e2e/{dataset-isolation,real-workbook}.mjs`, `tests/benchmarks/excel-benchmark.mjs`, `tests/fixtures/`, and unified CLI runner `tests/run.mjs`.
- **Verified Checks & Repository Metrics**:
  - Codebase reduced from `101` `src` files (`21,282` lines) to `66` files (`14,267` lines), docs from `17` to `4` files, production dependencies from `12` to `10` (`npm audit --omit=dev`: `0` vulnerabilities), and tracked repository bytes from `1,885,606` to `1,017,844` bytes.
  - `npx tsc --noEmit`, `npm run lint` (`0` errors, `0` warnings), `npm run build` (`next build --webpack`, `10` routes, `.next/static` `3.53 MB`), and `npm run test:all` (`5` unit tests + `e2e:dataset-isolation` + `e2e:real-workbook` + `integration:security-and-backup` + `integration:intelligent-workbook`, zero external requests) all passed.


## 2026-12-08 — Milestone 1: Data-Source Selection & 5-Stage Shell

- Created recoverable Git checkpoint `checkpoint/pre-intelligent-excel`.
- Added `/sources` (`src/features/sources/sources-view.tsx`, `src/app/(app)/sources/page.tsx`) presenting **Spreadsheets** (`Microsoft Excel — Available`, `CSV / Google Sheets / OpenDocument Spreadsheet — Coming Soon`) and **Databases** (`MySQL / PostgreSQL / SQLite / Microsoft SQL Server — Coming Soon`) with disabled non-navigable placeholders while preserving the internal CSV parsing engine.
- Updated `/` (`src/app/page.tsx`, `src/components/landing/landing.tsx`) to link primary CTAs cleanly to `/sources` and reflect Excel-first input support without altering homepage visual layout or themes.
- Updated `src/components/layout/app-shell.tsx` to display the 5-stage workflow bar (`Upload → Preview → Clean → Dashboard → Report`), map `/cleaned` cleanly under `Clean`, enable full-viewport workbook sizing on `/preview`, `/clean`, and `/cleaned`, and scaffold `/cleaned` and `/report`.
- Verified `npx tsc --noEmit`, `npm run lint`, and `npm run build` (14 static page outputs across 13 App Router routes).


## 2026-12-08 — Milestone 2: Dedicated Excel Upload Experience

- Added OOXML `.xlsx` formula expression & missing cache extraction (`src/lib/parsing/xlsx-meta.ts`) mapped directly onto `Dataset` coordinates (`workbookFormulas`, `workbookFormulaCount`, `workbookMissingCacheCount`, `workbookTotalSheets`).
- Updated `src/lib/parsing/file-import.ts` (`excelAccept = ".xlsx"`, `excelOnly: true` option) so `/upload` enforces `.xlsx` workbooks cleanly with descriptive non-fallback errors while preserving internal CSV parsers.
- Updated `src/lib/storage/sample-project.ts` to construct a real multi-sheet `.xlsx` example workbook (`Sample_Retail_Workbook.xlsx`) locally for `Try an example workbook`.
- Updated `src/features/upload/upload-view.tsx` (`Upload your Excel workbook` with `Choose workbook`, `Try an example workbook`, `Resume saved work`, immediate auto-inspection, ambiguity-only review, and automatic navigation to `/preview`).
- Verified `npx tsc --noEmit`, `npm run lint`, and `npm run build`.


## 2026-12-08 — Milestone 3: Full-Screen Original Workbook Workspace

- Upgraded `src/features/spreadsheet/spreadsheet-preview.tsx` (`WorkbookWorkspace`) into a full-viewport Excel workspace supporting `"original"`, `"clean"`, and `"cleaned"` modes, rectangular cell and range selection (`A2:C5`), multi-cell TSV Copy, keyboard navigation (`Arrows`, `Shift+Arrows`, `Tab`, `Home`, `End`, `Enter`, `Escape`, `Ctrl/Cmd+C/V`), OOXML formula expression display (`fx =...`) in the formula bar, clear missing-cell display (`—`), cell issue highlights, and focus-target scrolling.
- Added bottom single-row horizontally scrollable worksheet tabs (`WorkbookBottomTabs` in `src/components/ui/workbook-tabs.tsx`) with scroll arrows, issue indicator counts, cleaned badges, and a searchable-order `Sheets` popover menu for workbooks with many worksheets.
- Wired `/preview` (`mode="original"`, `Clean workbook` primary CTA) and `/cleaned` (`mode="cleaned"`, `Generate Dashboard` primary CTA) plus responsive full-viewport `.wb-*` rules in `src/styles/app.css`.
- Verified `npx tsc --noEmit`, `npm run lint`, and `npm run build`.


## 2026-12-08 — Milestone 4: Integrated Spreadsheet Smart Cleaning

- Added `inspectIssueCellIndices()` (`src/lib/cleaning/profiling.ts`) to resolve affected `rowid` coordinates for in-grid issue highlighting and clickable cell navigation.
- Rebuilt `src/features/cleaning/cleaning-view.tsx` around `WorkbookWorkspace` (`mode="clean"`) with multi-sheet scanning, tab issue counts, collapsible smart-cleaning drawer, and confirmation-gated `Review & Apply Fixes` into `/cleaned`.


## 2026-12-08 — Milestone 5: Optional Browser-Local AI Intelligence

- Evaluated `@mlc-ai/web-llm@0.2.89` and added consent-gated local WebGPU inference (`SmolLM2-360M-Instruct-q4f16_1-MLC` ~210 MB / `q4f32_1` ~340 MB Apache-2.0) running in `src/lib/intelligence/model.worker.ts` with IndexedDB caching.
- Added strict Zod schema validation (`src/lib/intelligence/schema.ts`), prompt-injection isolation (schema/workbook content marked untrusted data, zero SQL/JS execution), hardware/buffer capability detection, cancellation, and transparent deterministic fallback (`src/lib/intelligence/local-ai.ts`).
- Added `"Enable enhanced local intelligence"` control (`src/components/ui/local-ai-toggle.tsx`) to Smart Cleaning (`/clean`) and Settings (`/settings`) with one-time download disclosure and cache clearing.
- Verified `npx tsc --noEmit`, `npm run lint`, `npm run build`, and `npm run test:unit` (including `tests/unit/intelligence.test.mjs`).



## 2026-12-08 — Milestone 6: Cleaned Workbook & Version Comparison

- Added multi-sheet cleaning summary strip (`wb-cleaned-bar`) and unresolved-issue check in `src/features/spreadsheet/spreadsheet-preview.tsx` so unmodified sheets show `Original (Unchanged)` and partially cleaned sheets display `Partially cleaned` with a quick review link back to `/clean`.
- Upgraded `Download cleaned Excel` inside `WorkbookWorkspace` (`mode="cleaned"`) to package multi-sheet `.xlsx` workbooks cleanly using `multiSheetWorkbookExport`.
- Added strict `tablesSignature` invalidation in `src/features/dashboard/dashboard-view.tsx` so manual cell edits or cleaning versions immediately recompute dashboard KPIs and charts.
- Verified `npx tsc --noEmit`, `npm run lint`, and `npm run build`.


## 2026-12-08 — Milestone 7: Validated Multi-Sheet Relationships & Deduplication

- Extracted `classifyWorkbookTables()` (`src/lib/analytics/table-classification.ts`) and wired it into `computeWorkbookAnalysis()` (`src/lib/analytics/workbook-analytics.ts`) to exclude duplicate representations (`Clean Reference`, raw copies, etc.), isolate helper/exercise/summary tables from KPI selection, identify potential append tables, and attach `sourceTable`, `sourceVersion`, and `calculation` metadata to KPIs and charts.
- Removed redundant full-table `analyzeBeginner()` passes during multi-sheet business model computation to accelerate large-workbook dashboard generation.
- Added unit tests (`tests/unit/workbook-analytics.test.mjs`) verifying duplicate suppression, helper exclusion, and lookup role detection.
- Verified `npx tsc --noEmit`, `npm run lint`, `npm run build`, and `npm run test:unit`.


## 2026-12-08 — Milestone 8: Intelligent Dashboard Showcase

- Upgraded `src/features/dashboard/dashboard-view.tsx` and `src/features/dashboard/chart-card.tsx` with landing-preview-inspired visual hierarchy: data scope & version attribution on header, KPI strip, and chart cards; full-width featured trend chart; summary breakdown & workbook table classification tables; optional 1-click confirmed relationship connection banner; local AI summary badge when enabled; and `Prepare PDF Report` primary CTA routing to `/report`.
- Added `.db-*` responsive styles in `src/styles/app.css`.
- Verified `npx tsc --noEmit`, `npm run lint`, and `npm run build`.


## 2026-12-08 — Milestone 9: Professional PDF Report & Exports

- Built `src/features/report/report-view.tsx` and wired `/report` (`src/app/(app)/report/page.tsx`) with paginated A4-style preview sheets, executive summary (with optional grounded Local AI takeaway when enabled), data overview & cleaning scope, KPI cards & table, embedded ECharts figures, methodology definitions, data-quality limitations, and browser-local footers.
- Extracted shared `downloadCleanedWorkbook` & `downloadOriginalWorkbook` helpers into `src/lib/exports/workbook-download.ts`, upgraded `buildWorkbookReport()` (`src/lib/analytics/workbook-analytics.ts`) into structured multi-page executive sections, and polished `exportReportPdf()` (`src/lib/exports/pdf.ts`) with Warm Stone table styling and clean `—` missing-value display.
- Added `.rp-*` report layout styles in `src/styles/app.css`.


## 2026-12-08 — Milestone 10: Real-World Acceptance, Multi-Browser & Scale QA

- Added iterative zero-recursion OOXML worksheet reader fallback (`readXlsxIterativeFallback` in `src/lib/parsing/xlsx-fast-reader.ts`) for large `.xlsx` sheets exceeding `read-excel-file/browser` SAX recursion depth, and optimized `extractXlsxFormulaMeta()` (`src/lib/parsing/xlsx-meta.ts`) to skip non-formula XML sheets before regex scanning.
- Fixed `DashboardView` readiness tracking (`analysisState` key check in `src/features/dashboard/dashboard-view.tsx`) for workbooks with duplicate/excluded sheets, fixed `.rp-*` CSS Grid horizontal overflow on tablet, wrapped mobile 5-stage navigation cleanly (`<= 560px`), removed duplicate report page kicker labels, and added singular/plural removed-row grammar in `WorkbookWorkspace`.
- Updated unit, E2E, integration, and `.xlsx` benchmark suites (`tests/unit/parsing.test.mjs`, `tests/e2e/dataset-isolation.mjs`, `tests/e2e/real-workbook.mjs`, `tests/integration/security-and-backup.mjs`, `tests/integration/intelligent-workbook.mjs`, `tests/benchmarks/excel-benchmark.mjs`) across `/sources`, `/upload`, `/preview`, `/clean`, `/cleaned`, `/dashboard`, `/report`, `/files`, and `/settings`.
- Verified:
  - `npx tsc --noEmit`, `npm run lint`, `npm run build` (14 static outputs, 0 errors), `npm audit` (`found 0 vulnerabilities`), and `impeccable detect --json` (`[]`).
  - `npm run test:all`: 10/10 unit tests passed, `PASS [e2e:dataset-isolation]`, `PASS [e2e:real-workbook]` (Edge + multi-viewport Light/Dark screenshots), `PASS [integration:security-and-backup]`, and `PASS [integration:intelligent-workbook]` (Chapter 6 multi-block, OOXML formulas, duplicate suppression, PDF export, and 16-sheet menu switching) — 0 external requests across all browser checks.
  - Multi-browser verification in Brave Browser (`node tests/run.mjs --workbook`): `PASS [e2e:real-workbook]` (`external requests blocked: 0`).
  - `npm run test:bench` (`.xlsx` in Edge): `10,000` rows (0.25 MB) → upload-to-preview `2,754 ms`, grid render `5 ms`, clean scan `1,384 ms`, dashboard `2,484 ms`; `100,000` rows (2.47 MB) → upload-to-preview `66,337 ms`, grid render `10 ms`, clean scan `68,359 ms`, dashboard `65,778 ms`.

## 2026-12-13 — Expert Excel analysis and dashboard evidence

Baseline preserved on local branch `codex/pre-expert-367718e`. The homepage and stored original files were left intact. No deployment was performed.

- `salesMeasures` in `src/lib/analytics/semantic-analysis.ts` resolves quantities, prices and recorded amounts once. It excludes numeric codes, snapshots, rates and ambiguous price matches. The sales path reconciles recorded values, reports discrepancies and keeps order counts distinct from record counts. A shared identifier in two sales does not prove duplication.
- `src/lib/cleaning/profiling.ts` limits fuzzy spelling comparisons to matching record context. The cleaning panel preselects only eligible whitespace operations. Users still approve changes and links. Grid references and issue links use worksheet coordinates.
- `src/lib/analytics/workbook-analytics.ts` checks simple and two-column links against the current lookup and separates inventory and expense aggregation. Matching monthly sales registers can be appended after approval and overlap checks. `domain-plan.ts` adds conditional business metrics. `sales-pivots.ts` calculates rankings, paired groups, cumulative contribution, distributions and bounded period comparisons.
- Dashboard sections, scoped filters, group selection, supporting records and evidence-based findings reuse the same results as the report. Monthly details include period units and cumulative sales. The methodology includes dispersion statistics when enough amounts are available. PDF table rows now grow with wrapped content. Regenerated worksheet exports are distinct from the original download.
- Independent extraction from the fixture OOXML using decimal arithmetic, deduplicating by the entire sales row, produced 240 distinct orders, 702 units, INR 799,098 net sales, INR 324,603 gross profit, INR 408,450 operating expenses and INR −83,847 operating result. The real-workbook browser regression matched these targets. The Chapter 4, 6 and 7 cases used synthetic workbooks.
- Optional WebLLM controls are in Settings. A consented synthetic test in an isolated Edge profile downloaded from huggingface.co and raw.githubusercontent.com. Missing response schemas caused a real grammar error. After adding explicit JSON schemas, SmolLM2-360M-Instruct-q4f16_1-MLC returned indices [0,1] for the two supplied facts and structured workbook advice including a Region whitespace recommendation. Schema validation and field checks gate suggestions. The model does not execute operations. These two probes do not establish accuracy on arbitrary workbooks.
- During this milestone Edge covered restart recovery and the real workbook. Chromium passed the sales and composite-key suite. Brave passed the real-workbook suite. See TESTING.md for measured 10K, 100K and 1M timings. Production build generated 14 static outputs. TypeScript, ESLint and the full npm audit passed (0 vulnerabilities).
- Impeccable review used its local guidance and browser captures because the native context loader was unavailable. Reviewed the homepage, sources, upload, original, cleaning, working copy, dashboard, report, files and settings at desktop, tablet and mobile widths in both themes. Fixed mobile cleaning panel visibility, toolbar density, clipped PDF cells and duplicate cleaning actions. The answer-key PDF was also inspected as rendered pages. No formal accessibility conformance certification was performed.

### Final production checks

- The final Edge run passed 17 unit tests and all five browser suites with zero external requests intercepted. Verified the production server on IPv4 and IPv6 loopback at port 3000. The homepage, upload and dashboard returned HTTP 200. `/workspace` redirected to `/upload` with HTTP 307.

- Confirmed all six KPI strings in the downloaded PDF and the six preview cards. The original workbook download matched the supplied fixture byte for byte. The visual capture set contains 60 viewport/theme combinations. The expected HTTP 404 checks that the old SQL route is absent.
- On the acceptance path from the homepage, the user opens source selection, chooses Excel, selects a file and optionally confirms table selection. The original then offers one cleaning entry point. The answer-key workflow explicitly selects duplicate removal and two links, plus category decisions. Review and confirmation precede the working copy. From there, dashboard, report and PDF download each take one action. The interaction count varies with import ambiguity and optional fixes.
- A regression for a numeric price code and conflicting price units now checks that sales formulas require an unambiguous match. The dashboard omits growth when records have missing dates or amounts. The monthly table exposes running sales with units.

### Limits and remaining scope

- The automatic planner is strongest on itemized sales. Domain coverage shares semantic safeguards and selected derived rules. Bespoke KPIs, end-to-end examples for all 30 categories, arbitrary multi-hop modeling, general cross-tabs, RFM, forecasting, and every specialized visual in the full product brief remain incomplete.
- Append is limited to 2–24 matching sales registers with distinct order keys and disjoint dates. Probable copies are identified heuristically, not by full row-set equality. Boundary-month checks cannot establish full accounting coverage. Date and currency formats still require review. Excel formula calculation and lossless regenerated workbook formatting are unsupported.
- Group lists are bounded to 500 sales groups or 25 general groups. Supporting sales rows are capped at 50. Large grids use windows. Obsolete requests are ignored but in-flight SQL can finish. WebGPU availability, model behavior, browser memory and font coverage vary by device.

## 2026-12-13 — P0 real-world analytical accuracy

- Reproduced on the previous production build in an isolated Edge profile. Its stored cleaning recipe removed eight exact copies and five Salesperson blanks in pass one, then capped 68 Sales Amount values and removed seven Payment Status blanks. That leaves 480 rows and INR 3,690,430. The 487-row IQR ceiling was INR 23,925, consistent with the observed change to O0065. Those overrides required selection. The interface offered them alongside fixes and mislabeled the preselection count. Unit Price had no usable conversion for INR prefixes, blocking sales analysis. The old history counted 615 + 75 operations including deletions and number renderings such as 120 → 120.0. The reported 688 count was not reproduced exactly. No personal browser history was accessed.
- The working copy now separates cell edits from removals, lists applied steps, and compares reduced transaction tables by unambiguous original IDs. Full-column validation gates text conversion. The consolidated plan omits advanced overrides and combines reviewed exact copies, formatting, labels and three validated links. The confirmation shows staged financial totals and formula discrepancies where recognized. Earlier saved copies are unchanged. Undo to the original or reopen the original workbook to reapply.
- The independent fixture calculation and browser run both produced 492 distinct orders, 2,243 units, gross INR 5,807,310, discounts 233,224, net 5,574,086, COGS 3,533,370, gross profit 2,040,716, expenses 452,548 and operating result 1,588,168. Inventory had 423 units and two zero-stock products. The single expense currency was checked against the header. The snapshot stays independent of sales filters.
- Verified 65 cell edits and eight removals. All 492 exported rows reconcile. O0065 remains 96,000 and O0077 retains quantity 45. All products match. 491 customer matches plus unmatched O0181 (2,280) contribute to sales. Product and inventory keys match 20 of 20. Checked all months, categories, regions, channels and expense categories, top product and customer rankings, Online filtering, dashboard/report parity, all eleven downloaded PDF values and byte-identical original download. A deliberate cap plus Salesperson deletion previewed and saved 487 rows and INR 3,801,873, including O0065 at 24,550. Cancel and undo were exercised and undo restored the verified workbook rows.
- Scope limits include ambiguous formats left for review, transaction comparisons skipped when keys cannot be resolved, and snapshot totals independent of sales filters. The answer-key text file was unavailable. See TESTING.md for the independent reference method.
- Final checks passed on 2026-12-13. TypeScript, lint, production build (14 outputs), 17 unit tests and all six Edge suites passed. Each suite intercepted zero external requests. npm audit found zero vulnerabilities. The restarted production server returned HTTP 200 on localhost, IPv4 and IPv6 loopback at port 3000.

## 2026-12-13 — Workbook-wide cleaning and seven-domain acceptance

- The original education import lost two result rows when a blank mark appeared near the header. The parser now retains all 500 results. Import also includes the warehouse lookup beside the product catalog. The HR planner now identifies the employee directory by employment status and validates lookups before aggregating payroll separately from attendance.
- The default cleaning review shows proposed operations, example conversions where available, expected row counts, cell edits, applicable monetary impact and connections together. Advanced overrides remain optional. Statistical exceptions are retained and, for eligible product fields, compared with repeated observations for that product. Worksheet selection no longer selects the dashboard’s analytical scope.
- The training workbook exposed an incorrect assumption in the old copy test. Employees Copy differs in case and spacing. It stays separate, with a mean salary of 79,400 in the selected five-record employee table. Only the identical January copy is excluded from the monthly case. A security test initially timed out on a hidden CSV action. It now opens Downloads before checking formula-safe CSV.
- Independently recalculated the supplied synthetic answer key with local openpyxl, including time and category groups, regional totals, departmental counts, subject averages, snapshot history and warehouse quantities. The project application continues to calculate locally with DuckDB. The key and workbook files are test inputs only.

| Workbook | Verified results | Required actions through PDF |
| --- | --- | ---: |
| Clean sales | 500 records, 3,249 units, 5,155,650 sales with no inferred currency | 6 |
| Messy retail | 68 cell edits, 8 copies removed, 492 orders, INR 12,543,720 net sales and 4,455,360 operating result | 7 |
| HR | 100 employees, 74 active, 84.8% present, 3,406 hours, INR 4,914,000 January payroll | 7 |
| Finance | INR 1,296,900 income, 3,916,600 expenses, −2,619,700 cash flow and 10,458,400 budget remaining | 7 |
| Education | 493 graded results, 7 missing, mean 62.0568 and 388 passes, 78.7018% of graded results | 7 |
| Monthly append | 500 invoices, 2,761 units, INR 2,305,500 across three months | 6 |
| Inventory | 2,749 units at 28 May 2025, INR 2,101,100 cost, 5 zero stock, 21 below threshold, 75 separate tickets | 7 |

- Messy 500 retained all eleven reference figures in the earlier entry. Tested the advanced override and undo path, the 492 exported sales lines, unmodified original, grouped totals, channel filter and PDF. Real World, generated sales, security and backup, and intelligent workbook regressions also passed on Edge. The removed SQL route returned the expected 404.
- Inspected screenshots of the ten active screens and seven overviews in both themes, including desktop, tablet and mobile layouts. Reviewed rasterized PDF pages for the seven cases, including waterfall and spending heatmap. The approval workflow uses one extra action when changes or links require confirmation. No homepage or theme redesign.
- TypeScript, lint, 17 unit tests, 14 production build outputs and dependency audit passed with zero audit vulnerabilities. The production process answered HTTP 200 on localhost, 127.0.0.1 and IPv6 loopback at port 3000.

- The seven-case UI suite passed on Edge. After the final review and filter refinements, rechecked retail, HR and finance on Edge and all seven on Chromium and Brave with extra assertions on regenerated Excel values. Chromium also passed dataset isolation and restart recovery. The default Chromium headless shell was absent, so the installed Chromium executable was used. No external requests were observed in the browser suites.
- Limits remain. Automatic planning requires recognizable fields, compatible units and validated keys. It does not infer arbitrary joins or refresh Excel formulas. For large grids, scrolling stays within bounded row windows. The regenerated files contain data values. Download the original for formulas and formatting. Filtered report previews were checked against filtered dashboard metrics, and downloaded PDF figures against the reset scope. This run exercised the deterministic path without downloading or testing an optional model.

## 2026-12-19 - Inventory checks and filtered executive reports

- Recalculated the seven synthetic workbooks locally with openpyxl against AnalysisLab_7_Answer_Key.txt. The totals and group comparisons match the previous acceptance table. Messy 500 still has 492 records, 2,243 units, INR 5,574,086 net sales, INR 2,040,716 gross profit and INR 1,588,168 operating result.
- The first production run passed all seven on Edge, Chromium and Brave. tests/e2e/real-workbook.mjs now checks the filtered PDF itself for the selected value and each displayed KPI before resetting. It also exercises the optional full chart set, exported Excel data, byte-for-byte original download and browser restart. The retail case has 12 KPIs including 8 products below reorder level, independent of sales channel. The operating result stays hidden for a channel selection.
- Inspected the ten active screens and seven dashboard overviews at 1440, 768 and 390 pixels in both themes. The report previously showed workbook tabs and a source table before the figures. ReportView now places the summary and figures first, explains Excel export scope, and uses the dashboard chart order and visibility. The overview includes up to four charts. Source table sizes are labeled as pre-filter counts. The preview numbers sections because long tables can span PDF pages.
- Inventory checks in workbook-analytics.ts require complete reorder levels for the sales workbook comparison. In domain-plan.ts each snapshot must have complete quantities and unique, nonblank product/location keys after trimming. Invalid history suppresses the trend without discarding a valid latest count. The original files, approval defaults and saved data schema are unchanged.
- The generated depot case reproduced an invalid comparison before the snapshot change. Two observations of one item at the same location summed to 22 in January. February had 11 units across two locations. Chromium verified that the new code keeps 11 and suppresses that comparison. A second case retained 16 units and omitted the incomplete reorder count. Tests also hide a chart before opening the report.
- After the inventory and compression changes, reran all seven on Edge and the inventory case on Brave and Chromium. The seven default Edge PDFs were four pages each, 132,948 to 212,288 bytes. The clean sales overview dropped from 26,456,906 to 198,161 bytes using lossless image compression. Inspected rendered PDF pages and checked page numbers and text bounds with PDFium. The default preview and PDF now use straight segments for observed trends.
- TypeScript, lint, 17 unit tests, the production build (14 static outputs) and npm audit (zero vulnerabilities) passed. Dataset isolation and restart passed in Edge and Chromium. Edge Real World and Messy 500 passed including approval overrides, undo, export and original-file checks. The final Edge run also passed generated sales, security and backup, and the intelligent workbook regression with a 16-sheet switcher.
- Remaining scope: education and inventory still leave extra white space on the last chart page. Test denser pagination with long labels and more source tables next. PDF output uses built-in fonts with limited Unicode coverage. Dashboard style overrides are not reproduced in the report. Very large regenerated workbooks may export only the selected table as values. The optional model was not downloaded or exercised.

## 2026-12-19 - Cleaning approval and currency checks

- The earlier mobile approval dialog flattened fixes, examples, financial changes and connections into one paragraph. CleaningReview in src/features/cleaning/cleaning-view.tsx now puts the row and edit counts, original-file reassurance and financial changes ahead of fix details. Advanced overrides open the list by default. Proposed links flag unmatched rows that remain in totals. Match counts refer to the scanned input before applying the plan.
- The 500-row retail case showed 68 cell edits, 8 rows removed, INR 12,713,690 to 12,543,720 and one unmatched customer row retained. The original remains separate. The dialog uses the existing native modal, with Cancel focused by default. On Edge at 320×568, 667×320 and 1024×768, Shift+Tab and Enter expanded the fixes, both footer controls stayed visible and Escape returned to cleaning without applying the plan.
- financialImpact in src/lib/cleaning/pipeline.ts checks currency columns, recognized headers and markers in text amounts before showing a comparison. The sales dashboard exposes the currency field under Group by. A generated six-row workbook with EUR and INR did not show a combined total in the cleaning review or dashboard. The dashboard returned EUR 210 or INR 161 when filtered, and the INR report preview showed 161. A USD amount heading with EUR rows withheld sales totals.
- Recalculated the supplied synthetic workbooks locally using openpyxl. All seven reconciled to AnalysisLab_7_Answer_Key.txt. The separate Messy 500 case matched all eleven totals and the grouped reference results in tests/fixtures/messy-500.expected.json, including INR 5,574,086 net and INR 1,588,168 operating result.
- All seven UI cases passed on Edge, Brave and Chromium through filtered and unfiltered PDF downloads, regenerated Excel checks, original byte comparisons and restart. Inspected all ten active screens and the approval dialog in light and dark themes at desktop, tablet and phone sizes. The seven default reports stayed at four pages each. Rendering the 28 pages with PDFium at scale 1 produced no pixel differences against the previous pass. Text bounds and page numbering passed.
- TypeScript, lint, 17 unit tests, 14 production build outputs and npm audit passed with no audit vulnerabilities. Edge and Chromium passed multi-file isolation and restart. Edge passed the Real World and Messy 500 edit, undo and export workflows plus generated sales, security and backup, and 16-sheet integration checks.
- Limits and next checks: currency checks do not convert or verify exchange rates. Unknown currency markers and multiple code columns need more coverage. Approval previews show a short example per changed table when available. Next, test long multilingual labels and improve the remaining single-chart page spacing without losing report content. No optional model was downloaded or tested.

## 2026-12-19 - Comparable grades and shorter executive reports

- The previous education analysis averaged raw marks even when subjects had different maximum scores. planDomain now computes each valid mark as a share of its own maximum when more than one scale is present. The mean gives each graded result equal weight. Subject and class comparisons use the same units. The raw total is omitted for mixed scales. A single scale retains scores in marks. Missing, negative and above-maximum pass thresholds no longer produce a pass rate for affected graded results.
- In tests/sales.mjs a new generated workbook uses 50- and 100-mark subjects with one zero and one blank. Chromium returned 52% for the mean and 40% for the pass rate over five graded results. Selecting Mechanics returned 20 marks and 33.3333% passing. A 110-mark threshold for a 100-mark course withheld the pass rate. An Edge check with long subject names showed the full names in the PDF narrative and a 52% mean. At 320 px, Enter opened Excel downloads without horizontal page overflow.
- ReportView keeps the PDF action and dashboard link together. Excel downloads are under a keyboard-accessible disclosure and Start new analysis follows the report. buildWorkbookReport places a lone final chart alongside the notes. exportReportPdf measures wrapped chart captions before positioning the heading. Both the education and inventory examples fell from four pages to three with their final charts and source notes intact.
- Recalculated all seven synthetic cases locally with openpyxl and reconciled the separate Messy 500 grouped results and eleven totals, including INR 5,574,086 net sales and INR 1,588,168 operating result. TypeScript, lint, 17 unit tests, 14 production build outputs and the dependency audit passed with zero reported vulnerabilities.
- All seven cases passed on Edge, Brave and Chromium from upload through PDF, Excel and restart. Edge ran the two pagination cases separately from the other five. Edge and Chromium passed dataset isolation. Edge passed Real World and Messy 500 including edit, undo and original download checks. Generated sales, security, backup and the 16-sheet regression also passed. Inspected ten screens at desktop, tablet and phone sizes in light and dark themes with the Impeccable guidance.
- PDFium confirmed page numbering and text bounds across 26 pages (previously 28). Reports for cases 1, 2, 3, 4 and 6 were pixel-identical to the last pass at scale 1. Long chart labels may be abbreviated on the axes. The tested narrative retained the full names. Built-in PDF font coverage remains limited. Additional languages and large source tables are priorities for future testing. No optional model download or deployment.

## 2026-12-20 — Workbook interface and navigation

- [x] Phases 1–4. Inspected the ten screens and the workspace redirect. Removed the spreadsheet override that moved the wordmark from 110px to 16px at 1440px in the baseline. AppShell now uses the same header width on every workspace route. Shared tokens, stable scrollbar space, themed controls, keyboard menus and reduced motion are in src/styles and src/components/layout/app-shell.tsx.
- [x] Phases 5–10. Aligned the homepage, Excel source and upload flow with Upload → Preview → Clean → Dashboard → Report. WorkbookWorkspace keeps Preview and Clean at the same grid top. Improved sheet navigation, change examples and selected cell indicators. The importer has no fixed workbook byte limit.
- [x] Phases 11–13. Kept dashboard filters mounted during recalculation. Refined chart layout and PNG output. ReportView offers a readable section view and a local PDF page preview. The seven overview PDFs had 3, 4, 4, 3, 3, 4 and 3 pages respectively. Rendered all 24 with PDFium and checked numbering and text bounds. The finance report now uses three pages.
- [x] Phases 14–17. Added sheet and filename search, sorting, visible saved folder names and clearer deletion scope in My Files. Separated optional storage details in Settings. Improved empty states, tablet workbook controls and mobile menus. Confirmed keyboard and emulated touch interactions, including canceled deletion and multiple dashboard selections.
- [x] Phase 18. Inspected 120 Edge captures across ten screens in light and dark at 1920, 1440, 1280, 1024, 768 and 390px. No horizontal page overflow was detected. A mobile step label shifted about 1px during navigation. After the weight fix, node tests/run.mjs --layout passed on production across all six widths with a long filename. The Preview and Clean grid tops measured 237.7px at desktop and tablet widths and 273.7px at 390px.
- TypeScript, lint, 17 unit tests and 14 production build outputs passed. All seven workbook cases, two unchanged retail cases, isolation and restart, Real World, Messy 500, generated sales, security and backup, and the 16-sheet integration passed. The final mobile spacing, menu and upload message adjustments were rechecked with the production layout and touch flows. No changes to storage schemas or calculation logic.
- Limits. Validation used Edge on Windows and emulated touch. The PDF page preview depends on browser PDF support. Built-in PDF fonts retain their existing Unicode limitations. The optional model was not downloaded. A development run logged a Next.js router initialization warning on the redirect. The final production layout run passed without that warning.

## 2026-12-20 — Workbook performance, cleaning and filtered analysis

- Reused the inspected DuckDB table when the first storage key arrives. Previously the six-row sample bound a temporary key, causing Preview to reload the saved XLSX. The 12,000-row regression saw one Excel worker on upload and a second only after reload. Large files above 180,000 bytes use a dedicated reader with a browser fallback. Restored siblings share the most recent decode for 30 seconds. Upload warms the local engine and prefetches Preview.
- Reused the existing virtual grid. Small visible worksheets start checks after first paint. Each of the two worksheet caches holds up to 32 immutable version results, retries failures and separates replacements by storage key. No persistent schema changes.
- Counted actual category edits across repeated spellings. Matching groups keep their most frequent observed spelling with first appearance breaking ties. A selective test merged East/EAST and West/west in three cells, kept NASA intact and flagged an impossible date. Batched formula and spacing predicates across all text columns. Internal spacing changes require a decision. The workbook review discloses row removals separately.
- Replaced the second generic filter aggregation path with the same scoped calculations as the unfiltered view. Verified a mean of 14 for East in Dashboard, Report and downloaded PDF. Excluded cumulative amounts and precomputed averages from totals. Checked relationship key types before joining. Chart findings distinguish additive contributions from averages and compare consecutive observations. These comparisons describe observed values and cannot establish causality.
- Registered only supported chart types, skipped unchanged chart sizes and adjusted short comparisons, tablet KPI wrapping and the last chart row. PDF export waits for worksheet checks, reports unfiltered quality counts and splits oversized table rows at line boundaries. The Clean Sales overview went from four pages with one line on the last page to three.

### Route timings in milliseconds

Run `node tests/benchmarks/routes.mjs 3131 3000` against Next production and development respectively. Local Edge, Finance workbook, one warm-up and medians of three fresh browser contexts per server. Times run from activation to a route landmark after a 350 ms pause between steps. Preview includes import and confirmation when needed. Clean waits for the scan, Dashboard for a plot path and Report for a KPI. Report timing excludes PDF generation. The initial homepage time includes navigation to DOM content loaded.

| Destination | Production before | Production after | Development before | Development after |
| --- | ---: | ---: | ---: | ---: |
| Home | 177 | 189 | 276 | 295 |
| Sources | 23 | 25 | 281 | 301 |
| Upload | 16 | 16 | 1439 | 1753 |
| Preview | 1960 | 1566 | 2218 | 2290 |
| Clean | 752 | 519 | 2524 | 820 |
| Cleaned, unchanged | 34 | 36 | 304 | 774 |
| Dashboard | 352 | 338 | 963 | 1069 |
| Report | 554 | 236 | 1235 | 438 |
| Preview again | 36 | 35 | 127 | 137 |
| Clean again | 590 | 17 | 1307 | 79 |
| Files | 18 | 18 | 121 | 169 |
| Settings | 15 | 14 | 87 | 106 |

Production Preview improved 20%, Clean 31%, repeat Clean 97% and Report 57%. These small local samples vary with machine load. A production run during other checks reached Preview in 2799 ms. Development remained variable and several medians regressed. The first development visit to Sources took 11376 ms before and 9492 ms after, including compilation. Existing production link prefetching already made the first two transitions short. Engine startup now overlaps file selection, so some work moves earlier.

### Verification

- Passed 21 unit tests, TypeScript, ESLint and the production build with 14 static outputs. The committed source snapshot also type-checked separately.
- Edge and Chromium completed the Real World flow including edit, reload, undo, live filters, exports and original file recovery. Inspected captures from 1440×960, 768×1024 and 390×844 in light and dark. Layout checks covered six viewport sizes. The retired SQL route returned its expected 404.
- All seven answer-key cases passed on Edge. After the last pagination changes, reran 1, 4 and 7 on Chromium and 2, 3, 5 and 6 on Edge. Compared dashboard figures with the readable preview, PDF values, cleaned Excel and byte-identical original downloads. Rendered the seven overview PDFs with PDFium, checked text bounds and page numbering and inspected all 24 pages. The counts were 3, 4, 4, 3, 3, 4 and 3. The monthly append report keeps a short final disclosures page.
- Passed Messy 500, unchanged retail, isolation and restart, generated sales, security and backup, formula and multi-block parsing, and 16-sheet switching. The new `node tests/run.mjs --refinement` covers empty and ambiguous workbooks, selective category edits, invalid dates, filtered reporting, the 12,000-row grid and worker counts. Browser suites recorded no external data requests.
- Limits include emulated mobile and tablet viewports, built-in PDF font coverage and browser memory. Variant checks cover text columns with up to 500 distinct values. Near-duplicate detection remains sampled. No optional model download or deployment.

## 2026-12-20 — Excel repository preparation

Moved seven synthetic workbooks and their answer key to tests/fixtures/ without changing their bytes. Updated the seven-case runner, layout test and route benchmark. Simplified the Excel guide and README and added ignore rules for local credentials, data and exports. Preserved the existing interface and required DuckDB assets.

Before cleanup, the production build generated 14 static outputs. ESLint, TypeScript, 21 unit tests and the full production browser suite passed, including the seven relocated fixtures, isolation, restart, security, backup and 16-sheet coverage. Removed generated Next.js files, dependencies, test outputs and the incremental TypeScript cache. Use npm ci before rebuilding.

## 2026-12-20 — AnalysisLab rebrand

Updated the wordmark, icon, metadata, reports, package names, documentation and fixture paths. New backups use .analysislab.zip. The importer accepts both manifest names. Browser database, original file directory, theme and cross-tab channel identifiers remain stable for existing profiles on the same origin.

Verified npm ci, 21 unit tests, TypeScript, lint and the production build. Edge checked Excel uploads, navigation, PDF branding, exports, isolation, restart and restoration of both backup formats after reload. Repeated asset preparation produced matching hashes for the four DuckDB files. Checked the existing Vercel header configuration locally. No deployment was performed.
