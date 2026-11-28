# Cleanlytics — Progress Log

Last updated: 2026-11-29  
Current milestone: **M0 Complete → Next: M1 (Local Storage, DuckDB-Wasm, Projects & Multi-Format Import)**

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

## 2. Known Bugs, Stubs & Technical Gaps

No build or lint failures exist in the current codebase. The following intentional baseline stubs/gaps remain to be implemented in upcoming milestones:

1. **Dataset Selector Stub** (`src/app/workspace/workspace-shell.tsx:55`): Toolbar `<select>` is hardcoded `disabled` with a single `"No dataset"` option; not yet connected to a global project/dataset store.
2. **Placeholder Workspace Views** (`src/app/workspace/views.tsx`, `src/app/workspace/[module]/page.tsx`):
   - `projects`, `import-data`, `data-preview`, `cleaning-studio`, `analytics`, `smart-assistant`, `reports`, and `settings` currently render `ModulePlaceholder`.
   - `DashboardBuilder` is a static visual shell without Gridstack.js, Apache ECharts, or live filter/drill behavior.
   - `Overview` displays static empty state for Recent Projects.
3. **Engine Dependencies Not Yet Installed** (`package.json`): `@duckdb/duckdb-wasm`, `echarts`, `gridstack`, `@tanstack/react-table`, `@mlc-ai/web-llm`, Excel/PDF export packages, and a test runner (e.g., `vitest`) are deferred until their respective milestones.
4. **No `next.config.*` Yet**: Needs configuration in M1 when bundling/serving DuckDB-Wasm worker and `.wasm` assets for Next.js webpack builds on Vercel.
5. **Landing Page Theme**: `src/app/globals.css` implements a light-only palette on `/`, whereas `/workspace` supports full light/dark toggling (`data-dark="true"`).
6. **Remote Git State**: `origin` is configured (`https://github.com/satyearth/cleanlytics.git`) and reachable (`git ls-remote origin` succeeded with empty refs prior to first push).

---

## 3. Pending Tasks & Milestone Roadmap

- [ ] **M1 (Next)**: Local storage adapters (OPFS + IndexedDB fallback), DuckDB-Wasm Web Worker, global `WorkspaceProvider` + active dataset switcher, `projects` CRUD, and `import-data` (CSV, Excel, JSON, Parquet + clearly badged sample dataset) + unit tests.
- [ ] **M2**: `data-preview` with TanStack Table (DuckDB-backed pagination, sort, filter, column inspector) and `cleaning-studio` (live profiling, undoable non-destructive SQL transform pipeline, OPFS Parquet persistence).
- [ ] **M3**: `analytics` with Apache ECharts (distributions, correlations, time trends, IQR/Z-score/rolling anomaly detection, custom chart builder).
- [ ] **M4**: `dashboard-builder` with Gridstack.js + ECharts + KPI/table widgets, multi-page tabs, global filters, cross-filtering, drill-down hierarchies, plus live `overview` project/dataset cards.
- [ ] **M5**: `smart-assistant` with deterministic rule-based NL-to-SQL & insight generator + optional WebGPU WebLLM integration and pin-to-dashboard flow.
- [ ] **M6**: `reports` (CSV, Excel `.xlsx`, and PDF exports) and `settings` (storage diagnostics, WebLLM cache management, privacy audit, formatting/theme controls).
- [ ] **M7**: End-to-end automated tests, responsive + light/dark visual audit across all modules, Vercel production build/deploy verification, and hackathon tool-disclosure `README.md`.

---

## 4. Next Pending Implementation Milestone: M1

### Milestone 1 — Local Storage, DuckDB-Wasm Engine, Projects & Multi-Format Import
**Goal**: Establish real browser-local data storage and SQL execution so users can create/switch projects, import CSV/Excel/JSON/Parquet datasets (or load a sample dataset), persist them across page reloads, and select the active dataset in the workspace toolbar.

#### Scope & Deliverables
1. **Dependencies & Config**:
   - Install `@duckdb/duckdb-wasm` and a client-side Excel reader (e.g., `xlsx` or `exceljs`) plus `vitest` (devDependency) for unit testing.
   - Add `next.config.ts` configured cleanly for DuckDB-Wasm worker/WASM bundling on Vercel.
2. **Storage Layer (`src/lib/storage/`)**:
   - IndexedDB store for `Project` and `DatasetMetadata` records.
   - OPFS adapter for storing raw/Parquet dataset binaries with automatic IndexedDB blob fallback if OPFS is unavailable.
3. **DuckDB-Wasm Worker (`src/lib/duckdb/`)**:
   - Client-only singleton worker adapter supporting table registration from CSV, JSON/NDJSON, Parquet, and parsed Excel sheets, schema introspection (`DESCRIBE`), and safe query execution.
4. **Global Workspace State (`WorkspaceProvider`)**:
   - Wire `src/app/workspace/layout.tsx` and `workspace-shell.tsx` so the toolbar dataset `<select>` shows real datasets for the active project and switching datasets updates all views.
5. **Module Implementations**:
   - `/workspace/projects`: Create, rename, select, duplicate, and delete local projects; view per-project datasets and local storage footprint.
   - `/workspace/import-data`: Drag-and-drop & file picker for CSV, Excel (sheet picker), JSON/NDJSON, and Parquet; import options + 100-row schema preview; one-click sample dataset option; persists to OPFS/IDB and registers in DuckDB-Wasm.
6. **Verification**:
   - Unit tests for storage fallback logic, SQL identifier escaping, and multi-format import normalization.
   - `npm run lint` and `npm run build` pass cleanly; update `docs/PROGRESS.md` upon completion and commit atomically.
