# Cleanlytics — Architecture & Feature Blueprint

## 1. Product Vision & Non-Negotiable Constraints

Cleanlytics is a privacy-first, browser-native analytics and business intelligence platform inspired by Power BI. Users drop local data files into the browser, profile and clean columns, explore statistical summaries and anomalies, build interactive drag-and-drop dashboards, query data with optional local AI, and export reports—all without data ever leaving their machine.

### Core Constraints
- **Strict Local Privacy**: Zero network transmission of datasets, schemas, SQL queries, filter values, or insights. Zero analytics/telemetry SDKs.
- **Zero Infrastructure Cost**: No backend servers, cloud databases, authentication servers, API keys, or paid services. Deploys cleanly to Vercel as static/client-rendered Next.js routes.
- **Graceful Hardware Fallbacks**:
  - If OPFS is unavailable (e.g., restricted private-browsing contexts), fall back to IndexedDB chunk/blob storage.
  - If WebGPU / WebLLM is unsupported or not loaded, the Smart Assistant runs cleanly via the deterministic rule-based query & insight engine.
- **Real Computation Only**: Workspace modules must compute metrics from actual user-loaded datasets via DuckDB-Wasm (plus an optional clearly labeled local sample dataset for instant demo onboarding).

---

## 2. System Architecture

### 2.1 Technology Stack
| Layer | Technology | Status | Notes |
|---|---|---|---|
| App Framework | Next.js 16 (App Router, webpack), React 19, TypeScript (`strict`) | Installed | Static/SSG workspace routes; client-heavy data runtime |
| Styling & Icons | Tailwind CSS v4 + CSS custom properties + inline SVG (`Icon`, `Glyph`) | Installed | Shared light and dark tokens in `src/app/globals.css`, workspace primitives in `src/app/workspace/workspace.css` |
| Analytical SQL Engine | DuckDB-Wasm (`@duckdb/duckdb-wasm`) in Web Worker | Installed | Powers import, profiling, cleaning SQL, aggregations, anomalies |
| Local Persistence | OPFS + IndexedDB (`idb` or native wrapper) + `localStorage` (theme/UI prefs) | Dataset catalog and originals implemented | Raw/Parquet files in OPFS; metadata/layouts/pipelines in IDB |
| Data Grid | TanStack Table (`@tanstack/react-table`) | Installed | Paginated DuckDB-backed data preview |
| Visualizations | Apache ECharts (`echarts`) | Installed | Bar, line, area, scatter, pie/donut, heatmap, KPI sparklines |
| Dashboard Layout | Gridstack.js (`gridstack`) | Installed | 12-column draggable/resizable widget grid per page |
| Local AI | WebLLM (`@mlc-ai/web-llm`) + Rule-Based Fallback | Implemented | Opt-in WebGPU model with grammar-constrained SQL; instant rule-based fallback |
| File Import / Export | DuckDB-Wasm + `read-excel-file` + `pdfjs-dist` + `fflate` + `jspdf` + `zod` | Implemented | Import XLSX/ODS/CSV/TSV/TXT/JSON/JSONL/Parquet/XML/PDF/Paste/Blank/Combine; export CSV/XLSX/JSON/Parquet/PDF & `.cleanlytics.zip` backups |
| Testing | Playwright Core + Node assertions (`tests/*.mjs`) | Implemented | Headless Edge/Chromium suites (`import`, `--bi`, `--delivery`, `--security`, `--upgrade`, `--import-all`) with external network blocked |

### 2.2 Browser Runtime Topology

```text
+-------------------------------------------------------------------+
| Next.js Client Workspace Shell (src/app/workspace/*)              |
|  - WorkspaceContext (active project, active dataset, theme,       |
|    global filters, cross-filters, drill-down state)               |
+---------------+------------------------+--------------------------+
                |                        |
                v                        v
+-------------------------------+  +--------------------------------+
| DuckDB-Wasm Web Worker        |  | Local Persistence Layer        |
| - File ingestion (CSV/JSON/   |  | - OPFS: raw & cleaned Parquet/ |
|   Parquet/Arrow buffers)      |  |   source blobs                 |
| - Safe parameterized SQL      |  | - IndexedDB: projects, dataset |
| - Profiling & anomaly queries |  |   catalog, cleaning steps,     |
| - Dashboard widget queries    |  |   dashboards, report configs   |
+---------------+---------------+  +--------------------------------+
                |
                v
+-------------------------------------------------------------------+
| Presentation & Intelligence Modules                               |
| - TanStack Table (Data Preview)                                   |
| - Cleaning Studio (non-destructive SQL step pipeline)             |
| - Apache ECharts (Analytics & Dashboard widgets)                  |
| - Gridstack.js (Draggable/resizable canvas + cross-filtering)     |
| - Smart Assistant (Rule-based NLP->SQL + optional WebLLM)         |
| - Export Center (CSV, Excel, PDF)                                 |
+-------------------------------------------------------------------+
```

### 2.3 Next.js & Vercel Compatibility Notes
- DuckDB-Wasm and WebLLM use Web Workers and WebAssembly binaries. Keep heavy WASM/browser-only modules dynamically imported on the client (`"use client"` + `typeof window !== "undefined"` guards) so Next.js SSR/SSG pre-rendering in `npm run build` succeeds without browser-global errors.
- Configure `next.config.ts` when adding DuckDB-Wasm in M1 so worker/WASM assets bundle or serve cleanly from self-hosted/public assets without relying on external runtime endpoints for user data.

---

### Current import runtime

IndexedDB v2 stores projects and their active datasets. Existing imports appear in My workspace on upgrade. Duplicates have independent dataset IDs referencing immutable source blobs; deletion removes bytes only after the final catalog reference disappears. OPFS deletions are queued in IndexedDB for retry. Browser tabs refresh their catalog through BroadcastChannel.

IndexedDB v4 adds the `beginnerUploads` store. Each project can retain an unfinished upload with source files, sheet exclusions, chosen headers and a goal. Imported records keep the workbook header row and worksheet identity so rebuilding a table uses the original source and settings. Deleting a project or clearing local data removes its upload drafts. Beginner and Advanced share the original catalog, engines and asset formats.

`src/lib/data/engine.ts` materializes each source into a session-local DuckDB table and restores it on demand after reload. XLSX worksheets are decoded with read-excel-file. Preview queries sort on native column types and transfer one page of formatted values to TanStack Table. The npm predev/prebuild script stages the worker and WASM locally and caches checksum-verified JSON and Parquet extensions for the pinned engine version. A fresh build needs network access to acquire those static assets.

### Assistant runtime

Conversation records belong to immutable dataset versions. The optional WebLLM worker loads only after a model-load action. It receives schema and question locally and proposes SQL; the existing SQL compiler controls execution and results supply the answer. Cleaning suggestions open the existing review flow. Dashboard changes require confirmation.

### Analytical SQL

The editor compiles SELECT expressions using a field and function allowlist and a fixed local relation. Per-dataset IndexedDB metadata stores saved queries and history. Limits cover result dimensions, expression depth, query length and execution time.

### Dashboard runtime

Each dataset record can store multiple dashboards inside its project. Dashboard records contain Gridstack positions, chart mappings, appearance settings, drill fields and shared filters. Dataset chart queries aggregate in DuckDB before bounded results reach ECharts. Saved-query charts reuse the SQL compiler and apply dashboard filters to the base dataset before grouping. Selecting an original or cleaned version restores its dashboards. Duplicating a project copies the saved queries and layouts with its datasets.

### Cleaning versions

Cleaning Studio profiles the selected immutable table with DuckDB. Version history is a tree within each project. Each applied operation creates a Parquet dataset with a parent dataset ID, operation label, timestamp and affected-row count. Undo selects the parent and redo selects a child. Retaining sibling versions allows users to revisit earlier branches through the selector. Duplicating a project remaps the parent links. The quality score and mixed-type heuristic are explained in the studio.

## 3. Baseline vs. Planned Source Layout

### Existing Files (Preserve)
- `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`: Root layout and marketing landing page.
- `src/components/brand.tsx`, `src/components/icon.tsx`, `src/components/landing.tsx`, `src/components/dashboard-preview.tsx`: Landing UI and shared brand mark.
- `src/app/workspace/layout.tsx`, `src/app/workspace/workspace-shell.tsx`, `src/app/workspace/workspace.css`: Responsive shell, collapsible sidebar, mobile drawer, breadcrumb, light/dark theme toggle (`cleanlytics.workspace.theme`), dataset toolbar slot, `"Local only"` privacy pill.
- `src/app/workspace/modules.ts`, `src/app/workspace/glyph.tsx`: Navigation registry for 15 workspace pages, organized into five groups, and shared icons.
- `src/app/workspace/page.tsx`, `src/app/workspace/[module]/page.tsx`, `src/app/workspace/views.tsx`: Static routes for `/workspace` and `/workspace/[module]`.

### Target Modular Additions (`src/lib/` & `src/components/workspace/`)
- `src/lib/types/`: Core domain interfaces (`project.ts`, `dataset.ts`, `cleaning.ts`, `dashboard.ts`, `analytics.ts`, `assistant.ts`).
- `src/lib/storage/`: `indexeddb.ts`, `opfs.ts`, `workspace-store.ts` (storage adapter with OPFS + IDB fallback + quota check).
- `src/lib/duckdb/`: `client.ts`, `worker.ts`, `sql-helpers.ts` (identifier escaping, read-only query guard, Arrow/JS row conversion).
- `src/lib/import/`: `importers.ts` (CSV, Excel sheet parsing to Arrow/JSON/CSV, JSON/NDJSON normalization, Parquet ingestion, local sample dataset).
- `src/lib/profiling/`: `profiler.ts` (column stats, distributions, null/duplicate counts) and `anomaly.ts` (IQR, Z-score, rolling time-series spikes/drops).
- `src/lib/cleaning/`: `pipeline.ts` (pure SQL step compiler for non-destructive undo/redo transforms).
- `src/lib/analytics/`: `query-builder.ts` (chart query generation, filter/cross-filter/drill-down `WHERE` + `GROUP BY` composition).
- `src/lib/ai/`: `rule-engine.ts` (deterministic schema-aware NL-to-SQL & insight heuristics) and `webllm-engine.ts` (optional WebGPU client).
- `src/lib/export/`: `csv-export.ts`, `excel-export.ts`, `pdf-export.ts`, `project-bundle.ts`.
- `src/components/workspace/`: Reusable `WorkspaceProvider`, `ChartCard` (ECharts wrapper), `DataGrid` (TanStack Table), `FilterBar`, `GridCanvas` (Gridstack.js wrapper), and per-module feature components wired into `src/app/workspace/[module]/page.tsx` and `src/app/workspace/page.tsx`.

---

## 4. Core Domain Data Contracts

- **`Project`**: `{ id, name, description, activeDatasetId, createdAt, updatedAt }`
- **`DatasetMetadata`**: `{ id, projectId, name, originalFileName, format: "csv" | "xlsx" | "xls" | "json" | "parquet", storageKey, storageBackend: "opfs" | "idb", fileSizeBytes, rowCount, columnCount, columns: ColumnSchema[], cleaningSteps: CleaningStep[], activeStepCursor, createdAt, updatedAt }`
- **`ColumnSchema`**: `{ name, originalName, duckdbType, logicalType: "number" | "string" | "date" | "boolean", nullable, nullCount, distinctCount, min?, max?, mean?, median?, stdDev? }`
- **`CleaningStep`**: `{ id, kind: "trim" | "case" | "fill_null" | "drop_null" | "deduplicate" | "cast_type" | "rename" | "drop_column" | "replace" | "filter_rows" | "cap_outliers", label, params, createdAt }`
- **`DashboardConfig`**: `{ id, projectId, datasetId, name, pages: DashboardPage[], globalFilters: FilterRule[], updatedAt }`
- **`DashboardPage`**: `{ id, title, widgets: DashboardWidget[] }`
- **`DashboardWidget`**: `{ id, type: "kpi" | "bar" | "line" | "area" | "pie" | "scatter" | "heatmap" | "table", title, layout: { x, y, w, h }, query: WidgetQueryConfig, drillHierarchy?: string[], crossFilterSource?: boolean }`
- **`FilterRule`**: `{ id, column, operator: "eq" | "in" | "between" | "contains" | "gte" | "lte", values: unknown[], source: "global" | "cross_filter" | "drill", sourceWidgetId?: string }`

---

## 5. Feature Specifications by Workspace Module

### 5.1 Global Toolbar & Project Scope (`WorkspaceShell`)
- Replace disabled `"No dataset"` `<select>` with live project & dataset switcher synced to `WorkspaceProvider` (updates immediately on import/delete/switch).
- Preserve `"Local only"` privacy indicator and theme toggle (`light` / `dark`), propagating theme updates to ECharts and TanStack Table surfaces.

### 5.2 Overview (`/workspace`)
- Display active project summary, dataset count, active dataset dimensions (rows, columns, missingness %, storage footprint), recent projects list from IndexedDB, quick launch actions, and one-click sample dataset onboarding when empty.

### 5.3 Projects (`/workspace/projects`)
- Create, rename, open, duplicate, and delete local projects.
- View datasets, cleaning pipeline count, and dashboards associated with each project.
- Export/import local project metadata bundles (`.cleanlytics.json`) and view IndexedDB/OPFS storage usage.

### 5.4 Import Data (`/workspace/import-data`)
- Drag-and-drop dropzone and file picker accepting `.csv`, `.tsv`, `.xlsx`, `.xls`, `.json`, `.ndjson`, `.parquet`.
- Format-specific import options: CSV delimiter/header/encoding preview; Excel sheet picker; JSON root array/nested flattening preview.
- Automatic schema inference via DuckDB-Wasm, preview of first 100 rows before commit, raw storage into OPFS (or IDB fallback), and registration as active dataset.
- Built-in local sample dataset loader (e.g., Retail Sales / SaaS Metrics) clearly badged as sample data for zero-friction evaluation.

### 5.5 Data Preview (`/workspace/data-preview`)
- **TanStack Table** grid backed by DuckDB-Wasm cursor/offset queries (handles large tables smoothly without rendering 100k+ DOM rows).
- Multi-column sorting, global search & column-level filter inputs, column type icons (`#`, `Aa`, `Cal`, `T/F`), null cell styling, column pinning/visibility toggles, and slide-over column profile inspector.

### 5.6 Cleaning Studio (`/workspace/cleaning-studio`)
- **Live Data Profiling**: Column completeness bars, missing counts, unique counts, duplicate row summary, numeric quartiles/histogram mini-bars, and IQR/Z-score outlier counts.
- **Non-Destructive Transform Pipeline**:
  - Missing values: drop rows with nulls, fill with constant, mean, median, mode, or forward-fill.
  - Text hygiene: trim whitespace, normalize casing (lower/upper/title), regex/string find & replace.
  - Structure & types: rename/drop columns, cast types (string → number/date/boolean with safe `TRY_CAST`), split column by delimiter.
  - Quality & outliers: remove exact or key-based duplicate rows, cap/filter outliers (IQR / percentile bounds).
- **Pipeline Controls**: Undo, redo, toggle/remove step, inspect generated DuckDB SQL, inspect before/after row & null delta, and persist cleaned table as Parquet in OPFS.

### 5.7 Analytics (`/workspace/analytics`)
- **Automated Dataset Overview**: Key distributions, numeric summary table, categorical top-N frequency charts, correlation matrix (Pearson heatmap via ECharts).
- **Anomaly Detection**:
  - Distribution outliers via Z-score (`|z| > threshold`) and Tukey IQR fences (`Q1 - 1.5*IQR`, `Q3 + 1.5*IQR`).
  - Time-series anomaly detection (rolling mean ± k·stddev spikes/drops when a date/time column exists).
  - Interactive drill-down into flagged anomalous rows.
- **Custom Chart Workbench**: Pick chart type (Bar, Grouped/Stacked Bar, Line, Area, Scatter, Pie/Donut, Heatmap), X/Y/Series dimensions, aggregation (`SUM`, `AVG`, `COUNT`, `COUNT DISTINCT`, `MIN`, `MAX`), top-N limit, and save chart directly to Dashboard Builder.

### 5.8 Dashboard Builder (`/workspace/dashboard-builder`)
- Power BI-inspired 3-zone workspace preserving `.ws-builder` layout (main canvas + right inspector panels: **Fields**, **Visualizations**, **Filters**):
  - **Gridstack.js Canvas**: Drag, resize, snap-to-grid 12-column widgets, multi-page tabs, edit/presentation view toggle, widget duplicate/delete/configure actions.
  - **Widget Types**: KPI Card (metric + comparison/sparkline), Bar/Column, Line/Area, Pie/Donut, Scatter, Data Table (TanStack), Text/Notes card.
  - **Global Filters**: Page/report-level filter bar (categorical multi-select, numeric min/max, date range) compiled into DuckDB `WHERE` clauses.
  - **Cross-Filtering**: Clicking a data point/category on a chart highlights that selection and filters all sibling widgets on the page; clicking again or clicking "Clear cross-filters" resets.
  - **Drill-Down**: Configure ordered field hierarchies on a chart (e.g., `Region -> Country -> City` or `Year -> Quarter -> Month`); click/double-click to drill down, breadcrumb pill to drill up.

### 5.9 Smart Assistant (`/workspace/smart-assistant`)
- **Dual-Engine Architecture**:
  1. **Rule-Based Engine (Default, Always Available)**: Instant local analysis using active DuckDB schema + column profiling + deterministic intent/NL-to-SQL templates (supports aggregations, groupings, trends, top/bottom N, null/outlier diagnostics, correlations, and chart recommendations).
  2. **Optional WebLLM Engine (Local WebGPU)**: Detects `navigator.gpu`, lets user opt into downloading/caching a compact open-weights model locally in browser cache with live download progress, cancel/unload controls, and strict local execution.
- **Safety & UX**: Generated SQL is validated as read-only `SELECT`/`WITH`, shown transparently in an expandable SQL disclosure badge, executed locally in DuckDB-Wasm, and rendered with inline KPIs, ECharts preview, and one-click **"Pin to Dashboard"**.

### 5.10 Reports (`/workspace/reports`)
- **CSV Export**: Export raw, cleaned, or filtered active dataset via DuckDB-Wasm stream/Blob download.
- **Excel Export (`.xlsx`)**: Export workbook containing cleaned/filtered data sheet plus a Data Profile & Summary Metrics sheet.
- **PDF Export**: Generate clean multi-section local PDF report with title, timestamp, active filters, dataset KPIs, embedded high-DPI ECharts dashboard/chart images, and summary tables.

### 5.11 Settings (`/workspace/settings`)
- Theme switcher (Light / Dark), privacy audit panel (verifies zero external data endpoints), OPFS/IndexedDB storage inspector and cleanup tools, WebGPU/WebLLM cache management, and default number/date formatting options.

---

## 6. Hackathon Tool-Disclosure Compliance

Every milestone and final submission must adhere to applicable hackathon tool-disclosure requirements:
- Maintain accurate attribution of all AI coding assistants, WebLLM open-source model weights, and third-party open-source packages (`@duckdb/duckdb-wasm`, `echarts`, `gridstack`, `@tanstack/react-table`, `@mlc-ai/web-llm`, etc.).
- Never conceal AI-assisted code generation or present generated assets/code as unassisted work when disclosure is requested.
- Include a clear tool/stack disclosure section in submission documentation (`README.md` when added prior to submission).

---

## 7. Milestone Delivery Plan

1. **M0 — Foundation & Workspace Shell** *(Completed)*: Next.js landing page, workspace shell, theme system, 10 module routes, dashboard canvas skeleton.
2. **M1 — Local Storage, DuckDB-Wasm Worker, Projects & Data Import**: Install DuckDB-Wasm + Excel parser + Vitest; configure `next.config.ts`; implement OPFS/IndexedDB persistence, global `WorkspaceProvider`, toolbar dataset switcher, `projects`, and `import-data` (CSV/Excel/JSON/Parquet + sample dataset).
3. **M2 — Data Preview & Cleaning Studio**: Install TanStack Table; build virtualized/paginated DuckDB data grid, live column profiling, undoable SQL cleaning pipeline, and OPFS Parquet save.
4. **M3 — Exploratory Analytics & Anomaly Detection**: Install Apache ECharts; build distribution/correlation explorers, IQR/Z-score/rolling anomaly detection, and custom chart workbench.
5. **M4 — Power BI-Style Dashboard Builder & Live Overview**: Install Gridstack.js; build multi-page drag/resize dashboard canvas, KPI/chart/table widgets, global filter bar, cross-filtering, drill-down hierarchies, and live `overview` metrics.
6. **M5 — Smart Assistant (Rule-Based + WebLLM)**: Build deterministic NL-to-SQL & insight engine + optional WebGPU WebLLM integration with pin-to-dashboard actions.
7. **M6 — Export Center & Settings**: Build CSV, Excel, and PDF report exports plus storage/WebLLM/theme diagnostics in `reports` and `settings`.
8. **M7 — Hardening, Tests & Vercel Verification**: Full test suite, responsive/dark-mode QA across all 10 modules, bundle & Vercel production verification.

## Phase 1 implementation contracts

- `profiling.ts` calculates version-scoped summary metrics, rule violations and pattern-based sensitive-data hints. Fuzzy screening examines at most 400 eligible records. Profile selections are passed through browser session storage. Cleaning is a separate reviewed action.
- `cleaningPlan` in `cleaning.ts` compiles structured operations for standalone previews and recipe replay. Ordered fills require an ordering field. Fuzzy resolution reviews an anchor within a bounded sample. Masking and salted pseudonyms preserve the original source in history.
- `pipeline.ts` validates recipes, compiles local relations into connection-scoped temporary views, checks each intermediate schema and previews the output. Window expressions reuse the analytical expression parser. Join diagnostics use grouped key counts before evaluating the join. Pivot and transpose cap expansion at 100 columns or input rows respectively.
- Derived records retain their source IDs and structured steps. A refresh previews the recipe against a selected source, then replaces the target file and catalog metadata together, checking input storage keys within the transaction. Independent duplicates have their own bytes. Project duplication and restoration remap dataset IDs in relationships, measures and recipes.
- `modeling.ts` checks composite keys, cardinality, nulls and unmatched rows in DuckDB. A project model persists positions, roles, active edges, filter direction and measures. The planner checks for cycles and ambiguous paths, traverses many-to-one joins for aggregation and applies directional filters through existence checks.
## Module 7 analytics runtime

Analytics extends the existing workspace route. DuckDB-Wasm computes full filtered aggregates and returns bounded tables. The grouped workbench uses rollups, window ranks and full-group contribution denominators before applying display limits. Time series constructs a calendar grid so missing periods, boundary coverage and comparison eligibility remain visible.

Statistical inference, forecasting and clustering use cancellable local workers with bounded inputs. Scenario expressions pass through the allowlisted expression compiler and evaluate separately from the source dataset. Related analytics extends the existing checked model planner with composite grouping and scoped relationship filters. Named configurations and saved insights use the local catalog. Dashboard pins keep compatible mappings and filter context. Result CSV downloads use the local export utilities.

The bundled domain templates require explicit confirmation of mappings and assumptions. The Analytics module uses no model downloads or telemetry.

Advanced-technique presets are named, validated configurations in dataset IndexedDB metadata. They restore field mappings, method parameters and filters. Reopening checks the active schema and computes fresh results through the existing DuckDB and worker paths. Grouped chart selections can filter peer analytics views. Time-series insights can attach a bounded comparison of group contributions for adjacent complete periods.

### Module 8 SQL Studio execution and persistence

SQL Studio uses a CodeMirror DuckDB-oriented dialect, a local DuckDB-Wasm parser extension and a recursive query-tree validator. A project catalog maps public table aliases to safely quoted internal relations. Native prepared statements bind named values. Other workspace modules keep the existing limited SELECT compiler. Preview, comparison and export use separate row and size budgets. When the worker reports a fatal error, the browser rejects pending operations and invalidates its in-memory materialization cache. The next operation starts a new worker and reloads inputs from local storage. EXPLAIN uses DuckDB's reported plan. Persistent views are version-aware, validated application definitions expanded into CTEs. Derived Parquet snapshots use the same validator and catalog lifecycle. The per-dataset query book stores drafts, history, saved queries, views and learning progress in IndexedDB. See MODULE8.md for the exact supported syntax and verification.

### Module 9 Data Visualization Studio

The `/workspace/data-visualization` route provides a three-panel interactive studio (`visualization-studio.tsx`, `visualization-surface.tsx`) backed by `visualization-config.ts`, `visualization-query.ts`, `visualization-source.ts`, `visualization-option.ts`, `chart-renderer.ts`, and `visualization-export.ts`. Drafts, saved visualizations (up to 100 with version history), custom themes (up to 30), layout preferences, and workspace filters persist per project in IndexedDB (`Project.visualizations`) and remap cleanly across project backup/restore. Queries compile via parameterized DuckDB aggregations across raw datasets, versioned cleaning snapshots, saved SQL queries, Module 7 analytical techniques, and checked Data Model relationships/measures, rendering all 24 chart types via Apache ECharts with conditional formatting rules, statistical/forecast overlays, drill-down, linked peer cross-filtering, local PNG/JPEG/SVG/PDF/CSV/JSON exports, and independent or linked Dashboard Builder pins (`pinned-visualization.tsx`).

### Module 10 Professional Dashboard Builder

The `/workspace/dashboard-builder` route (`dashboard-builder.tsx`, `dashboard-grid.tsx`, `dashboard-widgets.tsx`, `dashboard-panels.tsx`, `dashboard.css`) extends Gridstack.js, Apache ECharts, DuckDB-Wasm, Module 7 analytics, Module 9 charts/pins, and local persistence cleanly via `board-types.ts`, `dashboard-schema.ts`, `boards.ts`, `dashboard-engine.ts`, and `dashboard-export.ts`. Multi-page dashboards, synchronized slicers, nested filters, 13 widget types (24 Module 9 charts, enhanced KPIs, pivot tables, slicers, text/images, shapes, navigation, insights, sparklines, progress bars, what-if scenario controls), deterministic Smart Dashboard Generation, 10 schema-mapped domain templates, bookmarks, storytelling, comparison view, snapshots, version history, Data Model calculated measures, Performance Analyzer, Diagnostic Inspector, Brand Kits, PNG/PDF/Portable JSON exports, and ZIP backup remapping all run 100% inside the browser with strict Zod validation.

### Module 11 AI Assistant

The `/workspace/smart-assistant` route (`assistant.tsx`, `assistant-panels.tsx`, `assistant.css`) is backed by `assistant-schema.ts`, `assistant-domains.ts`, `assistant.ts`, and `model.worker.ts`. Multi-thread conversations, preferences, and active thread pointers persist on `Project` (syncing cleanly to `Dataset.conversation` and remapped on ZIP backup restore). Rule-based deterministic fallback and grammar-constrained WebGPU WebLLM inference remain strictly offline for dataset execution (only opt-in CDN weight downloads touch remote assets), validating read-only DuckDB queries, Module 7 forecasts/techniques, non-destructive cleaning previews (`review()` -> confirmed `snapshot()`), Module 9/10 saves, and English/Hindi queries with Calculated Facts vs Interpretation vs Uncertainty disclosures.

### Module 12 Reports & Export

The `/workspace/reports` route (`reports.tsx`, `report-panels.tsx`, `reports.css`) and reusable `<ExportControls>` (`export-controls.tsx`) are powered by `report-schema.ts`, `reports.ts`, `pdf.ts`, `xlsx.ts`, `export.ts`, and `report-export.ts`. Multi-page structured reports combine DuckDB summaries, KPIs, ECharts figures, Module 7/8/9/10 linked artifacts, 10 domain-mapped templates, brand themes, and version snapshots. Exports run 100% locally via `jsPDF` (A4/Letter/Custom sizes, repeated headers, page ranges), multi-worksheet OOXML `.xlsx` (`fflate` streaming with frozen headers, auto-filters, widths, and numeric formats), Chart PNG/JPEG/SVG, Scoped CSV/TSV/JSON/Parquet, Portable Report JSON (Zod-validated), and full project ZIP backups.

### Presentation architecture

`design-tokens.css`, imported by `globals.css`, is the shared foundation for both themes. The public homepage supplies the neutral surfaces, monochrome actions, type scale, radii, spacing, and featured elevation. The workspace uses hairline panel boundaries and an orange focus and selection treatment. The landing page and `WorkspaceShell` subscribe to `cleanlytics.workspace.theme` and use the text-only `Brand` and geometric `Icon`/`Glyph` family. The rail and native mobile navigation dialog use the same module registry. The project and dataset selectors use `DatasetProvider`. `workspace.css` owns button, form, tab, table, feedback, and dialog treatments. `workspace-state.tsx` supplies dataset entry points and loading states, and `workspace-dialog.tsx` supplies modal confirmations and name prompts.

`chart-theme.ts` supplies palette, typography, axes, legends and tooltip defaults for ECharts through `chart.tsx`, `chart-renderer.ts` and the Visualization Studio option builder. Workspace charts read theme colors from CSS, and renderer and export code resolve the loaded Geist font for SVG and canvas. Paper exports have a light fallback. Explicit chart colors, fonts, and Dashboard Brand Kits take precedence. Dashboard PNG export renders the visible page's mounted widgets and fits chart graphics proportionally. Dashboard PDF includes rendered graphics from the active canvas and uses the existing summary export for other pages. See [REDESIGN.md](REDESIGN.md) for route coverage and verification.
