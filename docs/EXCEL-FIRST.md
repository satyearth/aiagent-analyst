# Cleanlytics — Excel & CSV First Specification

## Current workbook experience · 2026-12-13

The public entry point accepts Excel (.xlsx) only. CSV parsing remains internal. The earlier checklists below describe historical stages.

1. Choose Excel and select a local file. Review uncertain table selections.
2. Inspect the original. **Clean workbook** checks selected sheets. The panel preselects whitespace and validated format conversions. **Select verified fixes & links** also selects exact copies with a repeated transaction ID when the distinct rows have distinct IDs, channel and payment label casing, and validated links. **Review & Clean** shows operations, staged monetary impact and proposed connections for one confirmation. Missing descriptions and statistical extremes are retained unless explicitly overridden. Skipping keeps data unchanged.
3. **Generate Dashboard** distinguishes sales records, distinct order IDs and recorded or derived amounts. Rich sales datasets offer section navigation, ranked details, group selection, date filters and supporting records.
4. Select **Prepare PDF Report**, then **Download PDF Report**. Use the original download for workbook formatting and formulas. Regenerated Excel contains values and headers. Large regenerated exports can be limited to the active table.
5. Optional intelligence uses SmolLM2-360M-Instruct ([Apache-2.0 model card](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct)). WebLLM lists approximately 376 MB GPU memory for q4f16 or 580 MB for q4f32, plus browser overhead. Estimated downloads are 210–340 MB. No model is required.

## 1. Product Reset Overview

Cleanlytics is a privacy-first, 100% browser-local web application built around **four consumer-friendly operations**:

**Upload → Clean → Preview → Dashboard**

Users without technical, SQL, or BI knowledge upload an Excel workbook (`.xlsx`) or CSV file (`.csv`) and receive cleaned data, interactive charts, calculated KPIs, plain-language insights, and downloadable outputs entirely inside their browser.

### Core Privacy & Execution Invariants

- **100% Browser-Local Execution**: DuckDB-Wasm, ECharts, `read-excel-file`, OPFS, IndexedDB, and client-side PDF/XLSX/CSV export run inside the browser.
- **Zero Data Exfiltration**: Files, rows, queries, cleaning steps, and outputs never leave the device.
- **Zero External Services**: No user accounts, API keys, backend servers, cloud databases, or paid models required.
- **User Data & Recovery Safety**: Existing local IndexedDB (`datasets`, `projects`, `beginnerUploads`), OPFS snapshots, and user backups remain accessible in **My Files** and **Settings**. Pre-reset state is tagged in Git at `checkpoint/pre-excel-first-reset`.

---

## 2. Simplified Site Architecture & Routes

### Kept Public Routes & Interfaces

| Surface | Route | Purpose |
| --- | --- | --- |
| **Homepage** | `/` | Privacy-first landing page positioned around turning spreadsheets into clean data and dashboards. |
| **Upload** | `/upload` | Stage 1: Upload `.xlsx` or `.csv`, inspect workbook structure, preview sheets/tables cleanly. |
| **Cleaning** | `/clean` | Stage 2: Plain-language automatic issue detection, visual before/after previews, confirmation-gated fixes, undo/redo. |
| **Cleaned Data** | `/preview` | Stage 3: Full-width Excel-style spreadsheet viewer/editor with search, sort, filter, cell editing, Original vs Cleaned comparison, and download. |
| **Dashboard** | `/dashboard` | Stage 4: Automatic KPI cards, interactive charts, filters, plain-language insights, optional simple customization, and downloads. |
| **My Files** | `/files` | Saved workbooks, unfinished uploads, sheet groups, rename/duplicate/download/delete, backup restore. |
| **Settings** | `/settings` | Light / Dark / System theme, browser storage indicator, Backup & Restore, separated Clear Saved Data. |

Legacy `/workspace` redirects to `/upload` so existing bookmarks recover cleanly.

### Removed Obsolete BI Interfaces

- Beginner / Advanced mode toggle
- SQL Studio (`sql-editor.tsx`)
- Smart AI Assistant & WebLLM worker UI (`assistant*.tsx`, `model.worker.ts`)
- Data Model manual editor (`data-model.tsx`)
- Transformation Studio (`transform-data.tsx`)
- Standalone Data Profiling & Statistics/Forecasting/Clustering modules (`data-profiling.tsx`, `analytics.tsx`, `module7-*.tsx`)
- Manual Visualization Builder (`visualization-*.tsx`), Manual Dashboard Builder (`dashboard-*.tsx`), Manual Report Builder (`reports*.tsx`)
- Multi-format non-Excel/CSV upload UX (`import-data.tsx`)
- Permanent multi-group sidebar shell (`workspace-shell.tsx`) and `/workspace/[module]` / `/workspace/beginner/[view]` routes

### Navigation Model

- **Minimal Horizontal Header**: `Cleanlytics | My Files | Theme | Settings`
- **No permanent sidebar**
- **Workflow Progress Indicator** (inside active workflow pages `/upload`, `/clean`, `/preview`, `/dashboard`):
  `Upload → Clean → Preview → Dashboard`
  Supports safe backward navigation between stages without discarding saved data.

---

## 3. Preserved Internal Engines (`src/lib/`)

- `src/lib/parsing/workbook-structure.ts` — header detection, offset/multi-row headers, side-by-side/stacked regions, summary/exercise/note classification
- `src/lib/database/engine.ts` — DuckDB-Wasm table registration, OPFS/Parquet materialization, paginated queries, inspection
- `src/lib/parsing/import-parsers.ts` — encoding detection (`UTF-8`, `UTF-16`, `Windows-1252`), delimiter handling, date preservation, deduplicated headers
- `src/lib/cleaning/cleaning.ts` & `cleaning-options.ts` — batch/row cleaning steps, review checks, duplicate/missing/format normalization
- `src/lib/cleaning/pipeline.ts` — ordered transform pipeline execution and snapshot lineage
- `src/lib/analytics/workbook-analytics.ts` & `semantic-analysis.ts` — semantic roles, multi-sheet relationship inference, business/financial KPIs & insights across 30+ domains
- `src/lib/storage/catalog.ts` & `backup.ts` — IndexedDB/OPFS persistence and ZIP project backup/restore
- `src/lib/exports/export.ts`, `xlsx.ts`, `pdf.ts` & `src/lib/charts/*` — formula-safe CSV, XLSX, PDF/PNG exports and ECharts rendering

---

## 4. Implementation Checklist (Phases 1–10)

### Phase 1: Scope Reduction, Checkpoint & Foundation
- [x] Create recoverable Git tag `checkpoint/pre-excel-first-reset` before removing obsolete BI UI.
- [x] Create `docs/EXCEL-FIRST.md`.
- [x] Replace multi-group permanent sidebar with minimal horizontal header (`Cleanlytics | My Files | Theme | Settings`) and 4-stage workflow bar (`Upload → Clean → Preview → Dashboard`).
- [x] Create clean routes (`/upload`, `/clean`, `/preview`, `/dashboard`, `/files`, `/settings`) and `/workspace` → `/upload` redirect.
- [x] Remove obsolete BI UI modules, public routes (`/workspace/[module]`, `/workspace/beginner/[view]`), and dead BI dependencies (`codemirror*`, `sql-formatter`, `gridstack`, `@mlc-ai/web-llm`, `model.worker.ts`).
- [x] Pass `npm run lint` and `npm run build` with existing storage untouched.

### Phase 2: Homepage & 4-Stage Navigation Polish
- [x] Update homepage copy & preview (`Persuade` mode) to focus clearly on Excel & CSV upload → clean → preview → dashboard.
- [x] Single clear primary CTA into `/upload`, consistent Warm Stone / Obsidian tokens, zero BI jargon.
- [x] Verify Homepage build + lint cleanly across desktop/tablet/mobile routes.

### Phase 3: Excel (`.xlsx`) & CSV Import Reliability
- [x] Upload UX strictly `.xlsx` & `.csv` (drag/drop, Choose file, Try sample data, Resume recent work).
- [x] Auto-inspect upon upload with cancel, progress state, and human-friendly error messages.
- [x] Preserve multi-sheet workbook grouping, cached formula values, offset/merged/multi-row headers, multi-region selection only when ambiguous.

### Phase 4: Comprehensive Smart Cleaning (`/clean`)
- [x] Auto-scan selected sheets with plain-language issue grouping, before/after examples, and impact notes.
- [x] Preselect ONLY lossless safe formatting fixes; require explicit user choice for deletions, duplicates, missing fills, category merges, outliers, ambiguous dates.
- [x] Single primary `Review & Clean` action, fast `"Your data is ready"` path for clean files, undo/redo, step skip.

### Phase 5: Full-Width Excel-Style Cleaned Data Page (`/preview`)
- [x] Full-width Excel-like spreadsheet grid: worksheet tabs, column letters/headers, row numbers, sticky headers, horizontal/vertical scroll, column resize.
- [x] Search, sort, filter, cell selection, copy/paste, inline cell editing persisted locally.
- [x] Human-readable dates/numbers, blank display instead of `NULL`, Original vs Cleaned comparison + highlight changes, undo/redo, compact history, Download cleaned file, primary CTA **`Proceed to dashboard`**.

### Phase 6: Semantic & Multi-Sheet Relationship Intelligence
- [x] Accurate automatic business role classification (KPIs, trends, categories, IDs, dates) across 30+ domains + General/Custom.
- [x] Multi-sheet relationship detection requiring explicit confirmation before combining sheets.
- [x] Guardrails preventing aggregated IDs, fabricated values, or unverified metrics.

### Phase 7: Automatic & Customizable Dashboard (`/dashboard`)
- [x] Executive title/summary, date & category filters recalculating KPIs + charts consistently.
- [x] 4–6 justified KPI cards + trend/comparison/distribution charts + plain-language findings & limitations.
- [x] Optional customization (period, category filter, chart type switcher, color palette, reorder, hide/restore, fullscreen, reset saved locally).

### Phase 8: Exports, My Files & Simple Settings
- [x] Local downloads: Cleaned Excel (`.xlsx` with honest disclosure), Cleaned CSV (formula-safe), Dashboard PDF/PNG, Original file.
- [x] `My Files`: completed & unfinished files grouped cleanly, Clean, Open Cleaned Data, Open Dashboard, Rename/Duplicate/Download/Delete, backup restore.
- [x] `Settings`: Theme (Light / Dark / System), local storage indicator, Backup & Restore, separated destructive reset.

### Phase 9: Performance, Accessibility & Visual QA
- [x] Verify 10K, 100K, and 1M row responsiveness (`--bench-excel`: 10K preview 18ms / dashboard 855ms; 100K preview 13ms / dashboard 9.0s; 1M preview 26ms / dashboard 78.5s), keyboard nav, responsive mobile/tablet/desktop Light/Dark layouts, and `impeccable detect --json --changed` (`[]`).

### Phase 10: Real-World Verification & Delivery
- [x] Verify `tests/fixtures/Cleanlytics_Real_World_Test.xlsx` against `tests/fixtures/Cleanlytics_Test_Answer_Key.txt` plus messy BOM/newline/formula-error CSV and fast-path clean workbook.
- [x] Pass `npm run lint`, `npm run build`, `npm audit`, offline Edge suite, update docs, commit atomically, push to `origin`, and serve cleanly on dual-stack `localhost:3000`.

---

## 5. Intelligent Excel Analysis Milestones (v2 Experience)

- [x] **Milestone 1 — Data-Source Selection & 5-Stage Shell**: Preserved approved homepage (`/`), routed primary CTAs to `/sources` (`Choose your data source` with Excel active & CSV/Google Sheets/ODS/Databases clearly marked Coming Soon), updated `AppShell` stage bar to `Upload → Preview → Clean → Dashboard → Report`, and added `/cleaned` and `/report` routes.
- [x] **Milestone 2 — Dedicated Excel Upload Experience** (`/upload`): Strictly `.xlsx` acceptance (`Drag & drop`, `Choose workbook`, `Try an example workbook`, `Resume saved work`), auto-resolve reliable decisions, ask only on ambiguity, auto-open Original Workbook (`/preview`).
- [x] **Milestone 3 — Full-Screen Original Workbook** (`/preview`): Full-viewport spreadsheet workspace with bottom worksheet tab strip, formula/value bar, cell/range selection, compact toolbar, primary `Clean workbook` CTA.
- [x] **Milestone 4 — Integrated Smart Cleaning** (`/clean`): In-workbook scanning across all selected sheets, cell highlights, tab badges, clickable references, collapsible panel, `Review & Apply Fixes`.
- [x] **Milestone 5 — Optional Browser-Local AI**: Consent-gated `"Enable enhanced local intelligence"` via `@mlc-ai/web-llm` in Web Worker with structured schema validation and deterministic fallback.
- [x] **Milestone 6 — Cleaned Workbook & Comparison** (`/cleaned`): Original/Cleaned toggle, changed-cell highlights, removed-row & corrected-cell counts, manual edits + cache invalidation, `Generate Dashboard`.
- [x] **Milestone 7 — Validated Multi-Sheet Relationships**: Deduplicate raw vs derived sheets, validate keys & join multiplication before dashboard aggregation.
- [x] **Milestone 8 — Intelligent Dashboard Showcase** (`/dashboard`): Editorial hierarchy modeled after landing preview, scope & period metadata, rich KPI/trend/comparison/distribution charts, primary `Prepare PDF Report` CTA.
- [x] **Milestone 9 — Professional PDF Report** (`/report`): Complete paginated executive report preview with `Download PDF Report`, `Download cleaned Excel`, `Download original workbook`, and `Start new analysis`.
- [x] **Milestone 10 — Acceptance, Multi-Browser, Benchmark & UX QA**: Verify fixtures, 15+ sheet workbooks, Chapter 4/6 synthetic/local workbooks, Edge/Chromium/Brave checks, screenshots, and `localhost:3000`.
