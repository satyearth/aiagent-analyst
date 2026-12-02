# Cleanlytics

Cleanlytics is a privacy-first, browser-based analytics and BI platform with a premium, Power BI-inspired interface.

## Core Privacy & Product Invariants

- **100% browser-local execution**: All dataset parsing, SQL querying, profiling, cleaning, anomaly detection, charting, AI inference, and exports run exclusively inside the user's browser.
- **Zero data exfiltration**: User datasets, schemas, queries, prompts, and derived outputs must never leave the browser or be sent to remote APIs, logs, or telemetry.
- **Zero mandatory external dependencies**: The application must operate completely without API keys, backend servers, cloud databases, or paid services.
- **No fake functionality**: Never ship hardcoded analytics numbers, mock query results, or fake AI answers inside workspace modules (the landing page hero preview in `src/components/dashboard-preview.tsx` is static marketing illustration only).

## Architecture & Tech Stack

- **Framework**: Next.js App Router (`src/app/`), strict TypeScript (`strict: true`), Tailwind CSS v4 + CSS custom properties, targeting Vercel deployment.
- **In-browser data engine**: DuckDB-Wasm (running in a dedicated Web Worker) for CSV, Excel, JSON, and Parquet ingestion, profiling, cleaning pipelines, anomaly queries, and analytics aggregations.
- **Local storage**: OPFS (Origin Private File System) for large dataset files/snapshots with IndexedDB fallback, plus IndexedDB for projects, dataset metadata, cleaning history, dashboard layouts, and assistant state. Use `localStorage` only for lightweight UI preferences (such as theme).
- **Visualization & UI libraries** *(install only when implementing the milestone that needs each)*:
  - Apache ECharts for interactive charts and visual exports.
  - Gridstack.js for draggable and resizable multi-widget dashboards.
  - TanStack Table for performant paginated/virtualized data preview.
  - WebLLM for optional WebGPU local AI with an always-available deterministic rule-based fallback.
  - Client-side export libraries for CSV, Excel (`.xlsx`), and PDF reports.

## Repository Layout

- `src/app/page.tsx`, `src/components/*`, `src/app/globals.css`: Public marketing landing page and shared SVG icons/branding.
- `src/app/workspace/`: Authenticated-free local BI workspace shell (`workspace-shell.tsx`), module registry (`modules.ts`), dynamic module route (`[module]/page.tsx`), theme styles (`workspace.css`), and module views (`views.tsx`).
- `docs/BLUEPRINT.md`: Complete target architecture, data contracts, and module specifications.
- `docs/PROGRESS.md`: Verified completed work, pending backlog, known gaps/bugs, and next milestone.

## Development Rules

- **Session startup**: Read `AGENTS.md`, `docs/BLUEPRINT.md`, and `docs/PROGRESS.md` before planning or editing code.
- **Preserve working code**: Inspect existing files before editing; reuse existing components, styles, and conventions (`Brand`, `Glyph`, `modules.ts`, `workspace.css` theme tokens); do not rebuild completed features.
- **Code quality**: Keep TypeScript strict, modular, and cohesive; implement related features together; avoid duplicate logic and speculative abstractions; install dependencies only when a feature actively uses them.
- **UI quality**: Maintain responsive layouts across desktop, tablet, and mobile breakpoints, plus consistent light and dark theme support (`.ws[data-dark="true"]`).
- **Scope & hygiene**: Limit edits to the requested task; preserve existing files and Git configuration; do not write temporary files outside the repo or commit artifacts/caches.
- **Verification**: Run relevant unit/integration tests plus `npm run lint` and `npm run build` after changes, and fix all errors before committing.
- **Progress tracking**: Update `docs/PROGRESS.md` after every completed milestone (and `docs/BLUEPRINT.md` if architecture or data models evolve).

## Git & Commit Rules

- Inspect `git status` and `git remote` before making commits.
- Make frequent, meaningful, atomic commits for completed sub-features or documentation updates.
- Use Conventional Commits: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `style:`, `chore:`.
- Never fabricate commits, rewrite existing history, or force-push.
- Never commit secrets, `.env*` files, `node_modules/`, `.next/`, `out/`, `.vercel/`, or build artifacts.
- Push verified commits to the configured remote (`origin`) when authenticated.

## Agent Handoff & Hackathon Tool Disclosure

- Multiple coding assistants may work sequentially on this repository; keep `docs/BLUEPRINT.md` and `docs/PROGRESS.md` notes exact (cite verified files, symbols, test/lint/build results, and observed gaps—never guess unverified state).
- **Hackathon tool disclosure**: Follow all applicable hackathon tool-disclosure requirements. Accurately disclose AI coding assistants, local AI models (WebLLM), open-source libraries, and developer tools used in project documentation and submission metadata; never obscure AI assistance or claim third-party/generated output as unassisted work.

## Phase 1 handoff

Use `docs/PHASE1.md` for the six-module acceptance checklist. Run the relevant `--phase1-preview`, `--phase1-profiling`, `--phase1-operations` and `--phase1-workflow` browser suites through `npm run test:import -- <flag>`. The workflow suite uses synthetic retail, employee and finance data. Keep transform recipe inputs structured and compile user expressions through the local field/function allowlist.

## Module 7 handoff

Run the `--module7-core`, `--module7-business`, `--module7-model`, `--module7-statistics`, `--module7-advanced` and `--module7-techniques` browser suites through `npm run test:import -- <flag>`. See `docs/MODULE7.md` for method limits, deterministic fixtures and the benchmark command. Keep values, mappings, model inputs and statistical computations in the browser.

## Module 8 handoff

Run `npm run test:import -- --module8-studio`, `--module8-workbench`, `--module8-advanced` and `--module8-worker`. The `--bench8` fixture covers 10K, 100K and 1M rows. Keep advanced queries behind the project-scoped DuckDB tree validator and preserve the smaller shared SELECT compiler used by other modules. See `docs/MODULE8.md`.

## Module 9 handoff

Run `npm run test:import -- --module9-core`, `--module9-charts`, `--module9-calculations`, `--module9-sources` and `--module9-recovery`. The `--bench9` fixture covers 10K, 100K and 1M rows. Keep strict Zod validation on imported configs/themes (`visualization-config.ts`), project-scoped DuckDB queries (`visualization-query.ts`), and versioned Dashboard Builder pins (`pinned-visualization.tsx`). See `docs/MODULE9.md`.

## Module 10 handoff

Run `npm run test:import -- --module10-core`, `--module10-advanced`, and `--bench10`. Keep strict Zod validation on imported dashboards & Brand Kits (`dashboard-schema.ts`), read-only DuckDB/Model queries (`dashboard-engine.ts`), clean JSON/PNG/PDF exports (`dashboard-export.ts`), and backwards-compatible `Dataset.boards` remapping (`backup.ts` / `catalog.ts`). See `docs/MODULE10.md`.

## Module 11 handoff

Run `npm run test:import -- --module11-core`, `--module11-analytics`, and `--module11-safety`. Keep untrusted schema/cell sanitization & Zod validation (`assistant-schema.ts`), read-only DuckDB SQL + explicit confirmation for cleaning snapshots/measures/dashboards (`assistant.ts`, `assistant.tsx`), WebLLM worker graceful GPU fallback (`model.worker.ts`), and conversation remapping (`catalog.ts`, `backup.ts`). See `docs/MODULE11.md`.

## Module 12 handoff

Run `npm run test:import -- --module12-core`, `--module12-templates`, `--module12-exports`, and `--bench12`. Keep strict Zod validation on portable reports (`report-schema.ts`), multi-page & PDF/XLSX/PNG exports (`pdf.ts`, `xlsx.ts`, `report-export.ts`), CSV formula-injection neutralization (`export.ts`), and report/brand-kit remapping (`catalog.ts`, `backup.ts`). See `docs/MODULE12.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
