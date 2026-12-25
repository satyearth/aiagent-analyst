# Analyst

Analyst is a local-first conversational data analysis application with optional AI planning. The chat workspace opens at `/`; manual workbook tools remain available at dedicated routes.

## Core Privacy & Product Invariants

- **100% browser-local execution**: Spreadsheet parsing, DuckDB-Wasm SQL queries, structure detection, data cleaning, profiling, statistical analysis, charting, and `.xlsx`/`.csv`/`.tsv`/`.json`/`.parquet`/`.pdf`/`.png` exports run exclusively inside the user's browser.
- **Local by default**: External AI planning requires explicit per-turn consent for the destination, question, and bounded redacted fields. Never transmit files, filenames, rows, results, or history automatically. Deterministic mode works fully offline.
- **Zero mandatory external dependencies**: The application operates completely without user accounts, API keys, backend servers, cloud databases, or paid external services.
- **Data integrity first**: Never silently fall back to sample data when a user file fails or loads; load sample data only when the user explicitly selects **Try sample data**. Never fabricate analytical numbers anywhere in the application. AI output may select tools or propose SQL, never compute results.

## Architecture & Tech Stack

- **Framework**: Next.js 16 App Router (`src/app/`), strict TypeScript (`strict: true`), Tailwind CSS v4 + CSS custom properties (`src/styles/`).
- **In-browser SQL & table engine**: DuckDB-Wasm (`src/lib/database/engine.ts`) with `autoinstall_known_extensions = false` and `lock_configuration = true`. Generated SQL passes `src/lib/database/select.ts`; backup and cleaning types pass `safeType()`.
- **AI integration**: `src/lib/ai/` (17 provider presets, streaming, encrypted browser vault), `src/lib/intelligence/` (optional WebLLM worker), `src/lib/agent/` (local planning, consent dialog, tool execution, offline parser), and `src/app/api/analyst/` (loopback-only OS keyring bridge active under `npm run local`).
- **Spreadsheet & file parsing**: `read-excel-file/browser`, iterative fallback reader, quote-aware delimiter/encoding parsers (`src/lib/parsing/`), and 2D worksheet table segmentation (`workbook-structure.ts`).
- **Local persistence & backwards compatibility**: OPFS (`cleanlytics-originals`) with IndexedDB fallback for binary blobs + IndexedDB `"cleanlytics-data"` v4 (`datasets`, `projects`, `originals`, `preferences`, `garbage`, `beginnerUploads`) in `src/lib/storage/catalog.ts`. Preserve existing store names, `BroadcastChannel("cleanlytics-catalog")`, `localStorage` theme key `"cleanlytics.workspace.theme"`, legacy archive compatibility (`analyst`, `analysislab`, `cleanlytics`), and the `/workspace` redirect to `/upload`.
- **Visualizations & exports**: Apache ECharts (`src/lib/charts/`), client-side XLSX (`fflate`), formula-safe CSV/TSV, and PDF (`jspdf`) in `src/lib/exports/`.

## Repository Layout

- `src/app/`: App Router pages — chat workspace at `/`, manual routes under `src/app/(app)/` (`/sources`, `/upload`, `/preview`, `/clean`, `/cleaned`, `/dashboard`, `/report`, `/files`, `/settings`), `/workspace` redirect, and the loopback API bridge (`src/app/api/analyst/route.ts`).
- `src/features/`: Feature views separated by stage (`chat/`, `upload/`, `cleaning/`, `spreadsheet/`, `dashboard/`, `report/`, `files/`, `sources/`, `settings/`).
- `src/components/`: App shell (`layout/`) and shared UI controls (`ui/`).
- `src/providers/` & `src/hooks/`: Client dataset catalog context (`dataset-provider.tsx`) and shared async error helper.
- `src/lib/`: Domain engines (`ai/`, `agent/`, `analytics/`, `charts/`, `cleaning/`, `database/`, `exports/`, `intelligence/`, `parsing/`, `storage/`, `utils/`).
- `src/styles/` & `src/types/`: Global design tokens, app stylesheets, and shared TS interfaces.
- `scripts/`: `local.mjs` (loopback + keyring launcher), `build-id.mjs` (deterministic build hash), `prepare-assets.mjs` (self-hosted DuckDB WASM staging), `keyring-smoke.mjs` (OS credential store check).
- `tests/`: Automated suite split into `unit/`, `integration/`, `e2e/`, `benchmarks/`, `fixtures/`, `sales.mjs`, and unified runner `tests/run.mjs`.
- `docs/`: Architecture (`ARCHITECTURE.md`), provider guide (`PROVIDERS.md`), testing guide (`TESTING.md`), changelog (`PROGRESS.md`), and README screenshots (`screenshots/`).
- `.github/workflows/ci.yml`: Linux and Windows verification.

## Development Rules

- **Session startup**: Read `AGENTS.md`, `docs/ARCHITECTURE.md`, and `docs/PROGRESS.md` before planning or editing code.
- **Preserve working code**: Reuse existing components, hooks, style tokens (`src/styles/design-tokens.css`, `app.css`), and engines; preserve existing storage schemas cleanly.
- **UI quality**: Maintain responsive layouts across 320–1920 px breakpoints, plus consistent light and dark themes (`.ws[data-dark="true"]`).
- **Verification**: Run `npx tsc --noEmit`, `npm run lint`, `npm run build`, and relevant `npm run test:*` suites after changes, fixing all errors before committing.
- **Progress tracking**: Update `docs/PROGRESS.md` after completed milestones using only verified symbols, file paths, and observed outputs.

## Git & Commit Rules

- Inspect `git status` and `git remote` before committing.
- Never fabricate commits, rewrite existing history, force-push, or commit secrets, `.env*`, `node_modules/`, `.next/`, `out/`, or generated artifacts.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
