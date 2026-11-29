# Cleanlytics — Hackathon Submission Brief

## Project Description
**Cleanlytics** is a privacy-first, browser-native analytics and business intelligence platform inspired by Power BI. Built with Next.js, DuckDB-Wasm, Apache ECharts, Gridstack.js, TanStack Table, and optional WebGPU WebLLM, it lets anyone clean messy files, run SQL, build interactive dashboards, query data with local AI, and export PDF/Excel/Parquet reports—without uploading a single byte of user data.

---

## Problem
Modern BI and data-prep tools require uploading sensitive spreadsheets, financial logs, or customer exports to cloud servers, paying per-seat SaaS fees, or configuring API keys and database infrastructure. For individuals, students, analysts, and privacy-sensitive teams, even quick exploratory charts carry data-governance friction.

## Solution
Cleanlytics moves the entire BI stack into the user's browser:
- **Zero-server SQL engine**: DuckDB-Wasm runs inside a dedicated Web Worker, querying CSV, Excel, JSON, and Parquet files stored in OPFS / IndexedDB.
- **Non-destructive versioned cleaning**: Every transform produces an immutable Parquet snapshot in a branching version tree with instant undo/redo.
- **Interactive Power BI-style canvas**: Gridstack.js + Apache ECharts support drag/resize layouts, global filters, cross-filtering, drill-down hierarchies, and presentation mode.
- **Hybrid local AI**: Deterministic rule-based NL-to-SQL & profiling works everywhere instantly; optional WebGPU WebLLM (`SmolLM2-360M-Instruct`) runs locally with grammar-constrained SQL output and explicit download consent.
- **Portable outputs**: Client-side PDF reports (`jspdf`), streaming OOXML `.xlsx` (`fflate`), CSV (with formula-injection neutralization), JSON, Parquet, and schema-validated `.cleanlytics.zip` project backups (`zod`).

## Innovation
1. **End-to-end zero-exfiltration BI**: Verified in automated browser tests with all external network requests blocked (`external === []`).
2. **Branching Parquet cleaning history in OPFS**: Non-destructive data prep with garbage-collected storage cleanup and multi-tab `BroadcastChannel` sync.
3. **Grammar-constrained WebGPU SQL + deterministic fallback**: Constrains compact 360M local model output to valid `SELECT` grammar compiled by a strict read-only SQL allowlist, ensuring zero hallucinated numbers or SQL mutations.
4. **1M-row browser capability**: Measured 1,000,000 rows imported, sorted in 235 ms, profiled/aggregated in ~5 s, and exported to Parquet in 864 ms locally in Edge.

---

## Technology Stack
- **Framework**: Next.js 16 (App Router, webpack), React 19, TypeScript (`strict`), Tailwind CSS v4
- **Data Engine & Storage**: `@duckdb/duckdb-wasm`, `idb` (IndexedDB v2), OPFS, `read-excel-file`
- **UI & Visualization**: `@tanstack/react-table`, `echarts`, `gridstack`
- **Local AI**: `@mlc-ai/web-llm` (`SmolLM2-360M-Instruct-q4f32_1-MLC` / `q4f16_1`) + custom deterministic rule engine
- **Exports & Validation**: `jspdf`, `fflate`, `zod`
- **Verification**: `playwright-core` (Edge + Chromium), `eslint`, Next.js production build

---

## Verified Test & Benchmark Summary
- `npm run lint`, `npm run build` (15 static outputs), `npm audit` (0 vulnerabilities).
- Headless browser suites (`import`, `--bi`, `--delivery`, `--security`) passed in both **Microsoft Edge** and **Playwright Chromium** with external requests blocked.
- WebGPU WebLLM suite (`--model`) passed in Microsoft Edge (`SmolLM2-360M-Instruct-q4f32_1-MLC` returned exact 32-row sample count).
- Performance benchmark (`--bench`, Edge): 10K rows (inspect 2.48s, sort 0.24s), 100K rows (inspect 2.74s, sort 0.23s), 1M rows (inspect 8.94s, sort 0.24s, analytics 4.99s, Parquet export 0.86s).

---

## AI & Open-Source Tool Disclosure
In accordance with hackathon transparency standards:
- **AI Coding Assistants Used**:
  - **OpenAI Codex**: Implemented initial M1–M4 data engine, catalog/OPFS storage, Data Preview, Cleaning Studio, Analytics, SQL Editor, Dashboard Builder, initial Smart Assistant/WebLLM worker, Reports view, and `import`/`bi`/`delivery` test scaffolding.
  - **Antigravity (Google Deepmind, Gemini 4 Hydrogen)**: Authored initial project architecture/progress specs, completed Phase 5 (WebLLM grammar/assistant fallback polish, local export filename handling, `jspdf` PDF report export, `fflate` + `zod` project backup/restore), implemented `Settings`, guided sample project onboarding, security hardening (CSV formula-injection neutralization, backup path checks, size limits), Vercel deployment config, 10K–1M row benchmarks, cross-browser/security test suites, and hackathon documentation.
- **Local AI Model Weights**: Optional client-side `SmolLM2-360M-Instruct` quantized MLC weights loaded via `@mlc-ai/web-llm` only upon user consent.
- **Open-Source Libraries**: Listed in `package.json` (`next`, `react`, `@duckdb/duckdb-wasm`, `echarts`, `gridstack`, `@tanstack/react-table`, `@mlc-ai/web-llm`, `read-excel-file`, `fflate`, `jspdf`, `zod`, `idb`, `playwright-core`, `tailwindcss`, `typescript`, `eslint`).
