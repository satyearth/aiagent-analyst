# Analyst

Analyst is a local-first conversational data analysis application with optional AI planning. The chat workspace opens at `/`; manual workbook tools remain available at dedicated routes.

## Core Privacy & Product Invariants

- **100% browser-local execution**: Spreadsheet parsing, DuckDB-Wasm SQL queries, structure detection, data cleaning, profiling, statistical analysis, charting, and `.xlsx`/`.csv`/`.pdf`/`.png` exports run exclusively inside the user's browser.
- **Local by default**: External AI planning requires explicit per-turn consent for the destination, question and fields. Never transmit files, filenames, rows, results or history automatically. Deterministic mode works fully offline.
- **Zero mandatory external dependencies**: The application operates completely without user accounts, API keys, backend servers, cloud databases, or paid external services.
- **Data integrity first**: Never silently fall back to sample data when a user file fails or loads; load sample data only when the user explicitly selects **Try sample data**. Never fabricate analytical numbers anywhere in the application. AI output may select tools but never computes results.

## Architecture & Tech Stack

- **Framework**: Next.js 16 App Router (`src/app/`), strict TypeScript (`strict: true`), Tailwind CSS v4 + CSS custom properties (`src/styles/`).
- **In-browser SQL & table engine**: DuckDB-Wasm (`src/lib/database/engine.ts`) for ingestion, profiling, cleaning pipelines, preview queries, study statistics and dashboard aggregations. Generated SQL passes the `src/lib/database/select.ts` compiler.
- **AI integration**: `src/lib/ai/` (17 provider presets, streaming, encrypted browser vault) and `src/lib/agent/` (local planning, tool execution, offline aggregation parser). `src/app/api/analyst/` is a loopback-only keyring bridge active under `npm run local`.
- **Spreadsheet parsing**: `read-excel-file/browser` + quote-aware delimiter/encoding parsers (`src/lib/parsing/`) + 2D worksheet table segmentation (`workbook-structure.ts`).
- **Local persistence & backwards compatibility**: OPFS (`cleanlytics-originals` directory) with IndexedDB fallback + IndexedDB `"cleanlytics-data"` v4 (`datasets`, `projects`, `originals`, `preferences`, `garbage`, `beginnerUploads`) in `src/lib/storage/catalog.ts`. Preserve existing store names, `localStorage` theme key `"cleanlytics.workspace.theme"`, persisted dataset/project field names, and the `/workspace` redirect to `/upload`.
- **Visualizations & exports**: Apache ECharts (`src/lib/charts/`), client-side XLSX (`fflate`), formula-safe CSV, and PDF (`jspdf`) in `src/lib/exports/`.

## Repository Layout

- `src/app/`: App Router pages — chat workspace at `/`, manual routes under `src/app/(app)/` (`/sources`, `/upload`, `/preview`, `/clean`, `/cleaned`, `/dashboard`, `/report`, `/files`, `/settings`), `/workspace` redirect, and the loopback API bridge (`src/app/api/`).
- `src/features/`: Feature views cleanly separated by stage (`chat/`, `upload/`, `cleaning/`, `spreadsheet/`, `dashboard/`, `report/`, `files/`, `sources/`, `settings/`).
- `src/components/`: Horizontal app shell (`layout/`) and shared UI controls (`ui/`).
- `src/providers/` & `src/hooks/`: Client dataset catalog context (`dataset-provider.tsx`) and shared async hooks.
- `src/lib/`: Domain engines (`ai/`, `agent/`, `analytics/`, `charts/`, `cleaning/`, `database/`, `exports/`, `parsing/`, `storage/`, `utils/`).
- `src/styles/` & `src/types/`: Global tokens, app stylesheets, and shared TS interfaces.
- `scripts/`: `local.mjs` launcher (loopback + keyring mode), `prepare-assets.mjs` (self-hosted DuckDB WASM staging), `keyring-smoke.mjs` (OS credential store check).
- `tests/`: Automated suite split into `unit/`, `integration/`, `e2e/`, `benchmarks/`, `fixtures/`, and unified CLI runner `tests/run.mjs`.
- `docs/`: Architecture (`ARCHITECTURE.md`), workbook guide (`EXCEL-FIRST.md`), provider guide (`PROVIDERS.md`), testing guide (`TESTING.md`), and verified changelog (`PROGRESS.md`).
- `.github/workflows/ci.yml`: Linux and Windows verification.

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
