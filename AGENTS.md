# Cleanlytics

Cleanlytics is a privacy-first, 100% browser-local Excel and CSV analytics web application built around four operations: **Upload → Clean → Preview → Dashboard**.

## Core Privacy & Product Invariants

- **100% browser-local execution**: Spreadsheet parsing, DuckDB-Wasm SQL queries, structure detection, data cleaning, profiling, charting, and `.xlsx`/`.csv`/`.pdf`/`.png` exports run exclusively inside the user's browser.
- **Zero data exfiltration**: User workbooks, filenames, schemas, queries, and derived outputs must never leave the browser or be sent to remote APIs, logs, or telemetry.
- **Zero mandatory external dependencies**: The application operates completely without user accounts, API keys, backend servers, cloud databases, or paid external services.
- **Data integrity first**: Never silently fall back to sample data when a user file fails or loads; load sample data only when the user explicitly selects **Try sample data**. Never fabricate hardcoded analytics numbers inside app features (landing preview in `src/components/landing/dashboard-preview.tsx` is marketing illustration only).

## Architecture & Tech Stack

- **Framework**: Next.js 16 App Router (`src/app/`), strict TypeScript (`strict: true`), Tailwind CSS v4 + CSS custom properties (`src/styles/`).
- **In-browser SQL & table engine**: DuckDB-Wasm (`src/lib/database/engine.ts`) for `.xlsx` and `.csv` ingestion, profiling, cleaning pipelines, spreadsheet preview queries, and dashboard aggregations.
- **Spreadsheet parsing**: `read-excel-file/browser` + quote-aware delimiter/encoding parsers (`src/lib/parsing/`) + 2D worksheet table segmentation (`workbook-structure.ts`).
- **Local persistence & backwards compatibility**: OPFS (`cleanlytics-originals` directory) with IndexedDB fallback + IndexedDB `"cleanlytics-data"` v4 (`datasets`, `projects`, `originals`, `preferences`, `garbage`, `beginnerUploads`) in `src/lib/storage/catalog.ts`. Preserve existing store names, `localStorage` theme key `"cleanlytics.workspace.theme"`, persisted dataset/project field names, and the `/workspace` redirect to `/upload`.
- **Visualizations & exports**: Apache ECharts (`src/lib/charts/`), client-side XLSX (`fflate`), formula-safe CSV, and PDF (`jspdf`) in `src/lib/exports/`.

## Repository Layout

- `src/app/`: App Router pages (`/`, `/upload`, `/clean`, `/preview`, `/dashboard`, `/files`, `/settings`, `/workspace` redirect).
- `src/features/`: Feature views cleanly separated by stage (`upload/`, `cleaning/`, `spreadsheet/`, `dashboard/`, `files/`, `settings/`).
- `src/components/`: Landing sections (`landing/`), horizontal app shell (`layout/`), and shared UI controls (`ui/`).
- `src/providers/` & `src/hooks/`: Client dataset catalog context (`dataset-provider.tsx`) and shared async hooks.
- `src/lib/`: Domain engines (`analytics/`, `charts/`, `cleaning/`, `database/`, `exports/`, `parsing/`, `storage/`, `utils/`).
- `src/styles/` & `src/types/`: Global tokens, landing/app stylesheets, and shared TS interfaces.
- `tests/`: Automated suite split into `unit/`, `integration/`, `e2e/`, `benchmarks/`, `fixtures/`, and unified CLI runner `tests/run.mjs`.
- `docs/`: Architecture (`ARCHITECTURE.md`), product spec (`EXCEL-FIRST.md`), testing guide (`TESTING.md`), and verified changelog (`PROGRESS.md`).

## Development Rules

- **Session startup**: Read `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/EXCEL-FIRST.md`, and `docs/PROGRESS.md` before planning or editing code.
- **Preserve working code**: Reuse existing components, hooks, style tokens (`src/styles/design-tokens.css`, `app.css`), and engines; preserve existing storage schemas cleanly.
- **UI quality**: Maintain responsive layouts across desktop, tablet, and mobile breakpoints, plus consistent light and dark themes (`.ws[data-dark="true"]`).
- **Verification**: Run `npx tsc --noEmit`, `npm run lint`, `npm run build`, and relevant `npm run test:*` suites after changes, fixing all errors before committing.
- **Progress tracking**: Update `docs/PROGRESS.md` after completed milestones (only state verified symbol names, file paths, and observed outputs).

## Git & Commit Rules

- Inspect `git status` and `git remote` before committing.
- Make clean atomic commits with Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `style:`, `chore:`).
- Never fabricate commits, rewrite existing history, force-push, or commit secrets, `.env*`, `node_modules/`, `.next/`, `out/`, `.vercel/`, or generated artifacts.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
