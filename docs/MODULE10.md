# Module 10 — Professional Dashboard Builder

The Dashboard Builder route is `/workspace/dashboard-builder`. It extends the existing Gridstack.js, Apache ECharts, DuckDB-Wasm, IndexedDB/OPFS, Module 7 analytics, and Module 9 visualization runtime strictly inside the browser. Source datasets remain immutable, and backwards compatibility with existing `Dataset.boards`, Analytics pins, SQL Editor pins, Assistant pins, Reports widget sources, and Module 9 pins is preserved.

## Implementation and verification checklist

### P0 — Core Dashboard Designer
- [x] Drag-and-drop Gridstack canvas: resize, move, duplicate, delete, snap-to-grid, alignment guides, multi-select, grouping, locking, z-layering, and custom dimensions.
- [x] Resizable, collapsible side panels (`Fields & Data`, `Inspector & Design`, `Selection`) and clean responsive Power BI-style workspace.
- [x] Full support for all 24 Module 9 chart types & variants plus linked and independent visualization pins.
- [x] Core & specialized widgets: KPI cards, charts, tables, pivot tables, slicers, text/rich notes, sanitized local images, shapes, navigation buttons, live auto-insight cards, sparklines, and progress indicators.
- [x] Global, page, and widget filters (categorical, numeric, date, relative-date, and nested AND/OR filter groups).
- [x] Undo/redo, autosave, keyboard shortcuts (`Ctrl+Z`/`Ctrl+Y`/`Ctrl+C`/`Ctrl+V`/`Delete`), copy/paste, and draft recovery.
- [x] Dashboard library: create, rename, duplicate, delete, search, favorites, folders, tags, and previews.
- [x] Desktop, tablet, and mobile responsive layouts & breakpoint overrides.

### P1 — Professional Dashboard Features
- [x] Multi-page dashboards: create, rename, reorder, duplicate, hide, delete, and navigate.
- [x] Cross-filtering, cross-highlighting, drill-down/up, drill-through target pages, synchronized slicers across pages, configurable per-widget interactions, and reset filters.
- [x] Custom tooltip details/metrics on widgets.
- [x] Selection panel (visibility/lock/order), format painter, and smart auto-tidy layout.
- [x] Built-in themes, custom palettes, typography, backgrounds, local logos, and reusable branding kits.
- [x] Dynamic titles (`{filter}` / metric interpolation), KPI period/target comparisons, growth indicators, target progress tracking, and conditional widget visibility.
- [x] Validated multi-table Data Model relationships, calculated measures, saved SQL queries, and Module 7 analytical sources (preventing double counting and ambiguous joins).
- [x] Edit, View, Presentation, Tablet Preview, and Mobile Preview modes.
- [x] Ten business templates (`Sales`, `Finance`, `Human Resources`, `Marketing`, `E-commerce`, `Education`, `Healthcare`, `Inventory`, `Supply Chain`, `Customer Analytics`) requiring valid user-confirmed field mappings and real DuckDB calculations.

### P2 — Advanced Dashboard Features
- [x] Deterministic Smart Dashboard Generator (schema analysis, KPIs, charts, slicers, auto-layout, preview before saving — no AI model required).
- [x] Dashboard storytelling mode using ordered pages, charts, text, annotations, and insights.
- [x] Bookmarks preserving active page, filters, slicers, scenario parameters, and cross-filter/highlight state.
- [x] Module 7 what-if scenario control widget with live deterministic recalculation.
- [x] Dashboard comparison view with comparable metrics and synchronized filters.
- [x] Timestamped read-only snapshots preserving actual query results and source versions.
- [x] Local dashboard version history and restoration.
- [x] Data freshness indicators, dependency tracking, stale-result detection, manual refresh, and schema remapping.
- [x] Performance Analyzer measuring actual per-widget DuckDB query and chart/DOM render timings.
- [x] Dashboard Inspector detecting broken mappings, invalid filters, overlapping widgets, missing linked pins, and model/config issues.
- [x] Browser-local PDF, PNG, and reusable JSON exports (current page or all pages).
- [x] Portable dashboard import/export with optional data inclusion, explicit confirmation, and strict Zod validation.
- [x] Full project backup/restore integration (`backup.ts` + `catalog.ts`) and browser restart recovery.

### Quality, Security & Final Verification
- [x] Strict Zod validation on dashboard JSON imports & brand kits; sanitized text/image rendering (no SVG script injection); read-only SQL/model guards.
- [x] Edge & Playwright Chromium offline runs (`external === []`), desktop/tablet/mobile screenshots (light + dark), and 10K/100K/1M-row benchmarks.
- [x] Pass `npm run lint`, `npm run build`, `npm audit` (no `--force`), Phase 1, Module 7 (including technique persistence), Module 8, BI, and Module 10 suites, push commits to `origin/master`, and keep `localhost:3000` running.

## Benchmarks (`--bench10`) & Verification Results

- **10,000 rows**: `loadMs: 2166`, `filterMs: 93`
- **100,000 rows**: `loadMs: 2522`, `filterMs: 95`
- **1,000,000 rows**: `loadMs: 4185`, `filterMs: 139`
- **Microsoft Edge (offline)**: `test:import`, `--phase1-preview`, `--phase1-profiling`, `--phase1-operations`, `--phase1-workflow`, `--bi`, `--upgrade`, `--delivery`, `--security`, `--module7-core`, `--module7-business`, `--module7-model`, `--module7-statistics`, `--module7-advanced`, `--module7-techniques`, `--module7-technique-persistence`, `--module8-studio`, `--module8-workbench`, `--module8-advanced`, `--module8-worker`, `--module9-core`, `--module9-charts`, `--module9-calculations`, `--module9-sources`, `--module9-recovery`, `--module10-core`, `--module10-advanced`, and `--bench10` all passed (`external === []`).
- **Playwright Chromium (`chromium-1248`, offline)**: `--module10-core` and `--module10-advanced` passed (`external === []`).
- **Build & Security**: `npm run lint`, `npm run build` (19 static/SSG outputs), and `npm audit` (`0` vulnerabilities) passed.

## Scope Notes & Known Limitations

- **Portable JSON embedded data cap**: Exporting a Portable Dashboard with optional embedded data bounds the embedded snapshot to 5,000 rows to protect browser memory and IndexedDB quota.
- **Image/PDF export capture**: Browser-local PNG and multi-page PDF exports composite ECharts SVG/canvas elements alongside lightweight card summaries strictly client-side via `jspdf` without third-party DOM capture services; custom widget tables exceeding viewport height are truncated to visible card previews in snapshot images while raw CSV/JSON exports preserve complete rows.
- **UI Data Model dimension selector**: Widgets bound to a Data Model calculated measure support choosing any dimension table and single grouping field directly in the Widget Designer; multi-field composite groupings remain available via `/workspace/analytics` (`Related tables`).
