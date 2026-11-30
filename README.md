# Cleanlytics

**Privacy-first, browser-native analytics and business intelligence — Power BI-inspired workflows running 100% locally in your browser.**

Cleanlytics lets users import CSV, Excel (`.xlsx`), JSON, and Parquet files, inspect and clean messy data with versioned Parquet snapshots, explore statistical summaries and IQR outliers, run restricted analytical SQL, build interactive drag-and-drop dashboards, query data with optional local WebGPU AI, and export PDF/XLSX/CSV/JSON/Parquet reports and full `.cleanlytics.zip` project backups—with **zero servers, zero API keys, and zero dataset exfiltration**.

---

## Key Features

- **Local Ingestion & Storage**: Drag-and-drop & multi-file import for Excel (`.xlsx`), OpenDocument (`.ods`), CSV, TSV, delimited `.txt`, JSON/JSONL/NDJSON, Parquet, XML, and digitally generated PDF tables (`pdfjs-dist`), plus Copy & Paste Data, Blank Table creation, dataset Append/Join, and 11 curated sample datasets across 10 domains. Auto-detects delimiters, headers, encoding (`UTF-8`, `UTF-16`, `Windows-1252`), and keeps advanced options collapsed by default, with OPFS + IndexedDB persistence.
- **Data Preview (`@tanstack/react-table`)**: DuckDB-backed search, per-column filtering, native-type sorting, and 25-row pagination.
- **Cleaning Studio**: Live profiling (completeness, duplicates, whitespace, mixed-type exceptions, Tukey IQR outliers, explained quality score), previewable transforms, and branching Parquet version history with undo/redo.
- **Analytics & SQL Editor**: Descriptive statistics, Pearson correlation, histograms, date trends, IQR outlier counts, plus SQL Studio with project-safe DuckDB queries, independent tabs, named parameters, a visual builder, plans, comparisons, saved views and local exports. See [Module 8](docs/MODULE8.md) for SQL compatibility and limits.
- **Dashboard Builder (`gridstack` + `echarts`)**: Multi-dashboard persistence, 11 widget types (KPI, Bar, Line, Area, Pie, Donut, Scatter, Histogram, Heatmap, Box, Table), global filters, cross-filtering, drill-down hierarchies, presentation mode, and guided sample dashboards.
- **Smart Assistant (`@mlc-ai/web-llm` + Rule-Based Fallback)**: Instant deterministic NL-to-SQL and cleaning diagnostics fallback on all devices, plus optional consent-gated WebGPU local AI (`SmolLM2-360M-Instruct` with grammar-constrained SQL) and one-click dashboard pinning.
- **Reports, Exports & Backups**: Editable multi-section reports with print preview/CSS and direct client-side `.pdf` export (`jspdf` + offscreen ECharts); formula-injection-safe `CSV`, streaming `XLSX` (`fflate`), `JSON`, and `Parquet` exports; and `.cleanlytics.zip` project backup/restore validated with `zod`.
- **Settings & Guided Onboarding**: Light/dark workspace theme, storage usage diagnostics, orphan cleanup, AI model cache management, confirmed full data wipe, and a one-click guided sample project on Overview.

---

## Architecture

```text
Next.js 16 App Router (Static/SSG UI Shell + Lazy Module Views)
  ├── Workspace Context & Multi-Tab Sync (IndexedDB v2 + BroadcastChannel)
  ├── Storage Layer (OPFS primary binary store + IndexedDB fallback)
  ├── DuckDB-Wasm Web Worker (self-hosted /public/duckdb/*, allow_community_extensions=false)
  ├── Presentation (TanStack Table, Apache ECharts, Gridstack.js, jsPDF, fflate)
  └── Optional WebLLM Worker (WebGPU SmolLM2-360M, explicit user consent only)
```

---

## Privacy Guarantees & External Asset Disclosure

- **Zero dataset exfiltration**: User files, schemas, queries, dashboard filters, assistant questions, and exports never leave the browser. Browser test suites verify `external === []` by aborting all cross-origin requests during import, cleaning, BI, export, backup, and fallback assistant flows.
- **Self-hosted engine assets**: During `npm run predev` / `npm run prebuild`, [`scripts/duckdb-assets.mjs`](scripts/duckdb-assets.mjs) copies `@duckdb/duckdb-wasm` worker/WASM files and downloads SHA-256-verified `json` and `parquet` extensions from `https://extensions.duckdb.org` into `public/duckdb/` so the app serves them from its own origin at runtime.
- **Optional WebLLM model download**: WebLLM weights (`SmolLM2-360M-Instruct-q4f32_1-MLC` / `q4f16_1`) are **never** downloaded automatically. Only when a user expands *Optional WebGPU model* in Smart Assistant and clicks *Download or load cached model* are model shards fetched from public HuggingFace/GitHub CDNs into browser IndexedDB cache.
- **Spreadsheet & injection defenses**: CSV exports neutralize formula-injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`); React escapes all rendered cells/headers; ECharts uses `richText` tooltips; `compileSelect` enforces a strict read-only `SELECT` AST; backup restore validates `manifest.json` with `zod` and blocks archive path traversal.

---

## Local Setup & Scripts

```bash
npm install
npm run dev          # Stages DuckDB assets & starts http://localhost:3000
npm run lint         # ESLint check
npm run build        # Stages DuckDB assets & builds production bundle
npm run start        # Serves production build
```

### Automated Browser Verification

```bash
npm run test:import                 # Import, preview, cleaning, projects, mobile & restart
npm run test:import -- --bi         # Analytics, SQL editor & Gridstack/ECharts dashboards
npm run test:import -- --delivery   # Exports, fallback AI, jsPDF reports & backup/restore
npm run test:import -- --security   # XSS, SQL/CSV injection, path traversal, guided demo & Settings
npm run test:import -- --upgrade    # Multi-sheet import, Excel preview, cleaning ops, templates & measures
npm run test:import -- --import-all # All 12 import sources, paste, blank, combine, XML/ODS/PDF security
npm run test:import -- --bench      # 10K, 100K & 1M row performance benchmark
npm run test:import -- --model      # Hardware WebGPU WebLLM inference test
```

---

## Measured Browser Performance & Limitations

Measured in headless Microsoft Edge on Windows against the production build (`--bench`, synthetic 5-column CSV):

| Dataset Size | CSV Size | Inspect & Load | Commit & Preview | Column Sort | Analytics + Stats | Parquet Export |
|---|---:|---:|---:|---:|---:|---:|
| 10,000 rows | 0.31 MB | 2,477 ms | 271 ms | 239 ms | 2,487 ms | 512 ms |
| 100,000 rows | 3.24 MB | 2,738 ms | 273 ms | 232 ms | 2,451 ms | 445 ms |
| 1,000,000 rows | 33.34 MB | 8,938 ms | 371 ms | 235 ms | 4,989 ms | 864 ms |

### Known Limitations
- **File & archive caps**: Single-file imports are capped at 250 MB and backup restore archives at 512 MB uncompressed to avoid browser-tab OOM.
- **CSV / Excel constraints**: CSV ingestion assumes comma delimiter and header row; `.xlsx` export caps at 1,048,576 rows, 16,384 columns, and 32,767 characters per cell.
- **WebGPU requirement**: Local WebLLM requires WebGPU hardware/browser support; unsupported devices use the deterministic rule-based assistant.
- **Tested browsers**: Verified on Microsoft Edge and Chromium (Windows); Firefox and Safari were not tested locally.

---

## Vercel Deployment

Cleanlytics is configured for zero-backend Vercel deployment (`vercel.json` + `next.config.ts`):

1. Connect the GitHub repository to Vercel (Framework Preset: **Next.js**).
2. Build Command: `npm run build` (runs `scripts/duckdb-assets.mjs` automatically via `prebuild`).
3. No environment variables, API keys, or external databases are required.
4. `vercel.json` applies security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`) and long-lived caching + `application/wasm` MIME headers for `/duckdb/*.wasm`.

## Phase 1 workspace

Import the multi-table retail sample from **Import Data → Sample Datasets**, then open **Transform Data**. Select January sales as the pipeline source, append February sales, preview the rows and confirm the new dataset. In **Data Model**, inspect and confirm relationships from the appended sales to Products and Customers. A model measure such as `SUM(Units)` can then be grouped by a dimension field.

**Data Profiling** runs a read-only audit. Select recommendations individually and review the affected records in **Cleaning Studio**. Cleaning recipes and transform pipelines save their output locally. Source replacement and derived refresh invalidate the output profile. Exported recipes can contain field names and literal values.

Run `npm run test:import -- --phase1-preview`, `--phase1-profiling`, `--phase1-operations` and `--phase1-workflow` against a production build. The latter two suites exercise DuckDB transformations, retail modeling and employee/finance fixtures. OpenAI Codex implemented and verified these Phase 1 additions.
## Module 7 analytics

Use Analytics to explore automatic summaries, grouped measures, time series, comparisons, statistical tests, forecasts and what-if scenarios. Explore also includes ten business templates, the related-table planner and advanced analytical methods. Confirm template mappings before calculating business metrics. Named analyses, forecast settings and scenarios are stored in the browser.

See [Module 7](docs/MODULE7.md) for method definitions, limits and verification results. OpenAI Codex implemented the upgrade using the existing DuckDB-Wasm, IndexedDB, ECharts and Playwright dependencies.
