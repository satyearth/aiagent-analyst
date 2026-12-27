# Analyst — Progress Log

## 28 December 2026 · FigCraft design system redesign

Redesigned the Analyst frontend from the read-only `AI-Agents-Design-System.figcraft` master file (`00 — Shared Design System`, `01 — Shared Components`, `02 — Analyst`, `05 — Settings and Providers`, `06 — Dialogs and System States`, `07 — Responsive Layouts`).

### Changes

- **Design tokens & typography**: Updated `src/styles/design-tokens.css`, `src/styles/globals.css`, and `src/app/layout.tsx` to the botanical sage and warm stone palette (`#faf9f6`, `#f1f0eb`, `#416b59` light; `#1d1e1b`, `#171815`, `#272824`, `#a3ceb6` dark), self-hosted **Inter**, **Source Serif 4**, and **JetBrains Mono**.
- **Brand marks & icons**: Exported the 3-bar ascending brand mark and 10-bar welcome waveform emblem into `src/components/ui/brand.tsx` and `src/app/icon.svg`, and expanded outline icons in `src/lib/utils/icons.ts`.
- **Chat workspace**: Updated `src/features/chat/workspace.tsx` and `src/features/chat/chat.css` with a 272 px collapsible sidebar, date-grouped conversation history, `Ctrl K` search shortcut, forest-green `New chat` button, local workspace badge (no fabricated account), elevated composer card with circular send button, quick-action chips (full-width chevron rows on mobile), and animated analyzing state.
- **Charts, manual routes & settings**: Updated `src/lib/charts/chart-theme.ts` to the botanical sage chart palette with solid hairline gridlines; replaced remaining legacy palette values in `src/styles/app.css`; refined modals, upload dropzone, segmented tabs, loading cards, and added a secret-reveal toggle (`Reveal secret` / `Hide secret`) in `src/features/settings/provider-settings.tsx`.
- **Tests**: Updated assertions in `tests/e2e/analyst.mjs` (dark surface color `rgb(39, 40, 36)`), `tests/e2e/real-workbook.mjs`, and `tests/integration/provider.mjs` (welcome headline `What would you like to analyze?`).

### Verification

- `npx tsc --noEmit`: 0 errors. `npm run lint`: 0 errors, 0 warnings. `npm run build`: succeeded.
- `npm run test:unit`: **64/64 passed**.
- `node tests/run.mjs --all`: **15/15 browser suites passed** (0 unexpected external requests).
- Visually verified recaptured light, dark, chart, map, settings, model picker, preview, and mobile (`390 px`) screenshots after fixing mobile header overlap, `Search chats` input border override, single-line sidebar actions, and dark-mode right scrollbar gutter.

### Finalization

- Removed unused icons from `src/lib/utils/icons.ts` (`cloud`, `plus`, `chevronDown`, `arrowLeft`, `sliders`, `moreHorizontal`, `arrowDown`, `layers`, `stop`) and unused CSS tokens from `src/styles/design-tokens.css` (`--banner`, `--data-muted`, `--radius-action`, `--radius-feature`, `--type-reading`, `--type-data`, `--type-heading`, `--leading-reading`, `--control-touch`, `--toolbar-height`).
- Updated Impeccable to `v4.13.21` and removed the untracked `.gemini/` hook folder created in the repo root.
- Replaced outdated screenshots with fresh captures of the redesigned app in `docs/screenshots/` (`welcome.png`, `conversation.png`, `analysis.png`, `settings.png`, `dark.png`, `mobile.png`), removing the old `workspace.png`.
- Updated `README.md` with the current default branch (`master`), design system summary, and screenshot links.
- Verified `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run test:unit` (64/64), and `npm audit` (0 vulnerabilities).

## 25 December 2026 · Full audit, security hardening, Windows & live NVIDIA verification

Full multi-agent audit and repair pass on Windows (`Node v24.19.0`, `npm 11.17.0`, Edge headless) across architecture, UI/UX, all 17 AI providers, data/SQL engines, security/privacy, testing/CI, and documentation.

### Key fixes verified

- **Security & privacy**: Strict DuckDB type allowlist (`safeType` + `DuckDbTypeSchema`), streaming backup ZIP extraction rejecting `__proto__`/forged sizes/non-0-or-8 methods with SHA-256 checksums, bounded `chatArchive` schemas, `xlsx-fast-reader` OOXML dimension/padding DoS guards, CSV/TSV formula header and leading-whitespace neutralization (`resultCsv` and `csvSafeQuery`), `compileSelect` hardening (`DISTINCT`/window/alias/`concat` cap), DuckDB `autoinstall_known_extensions = false` + `lock_configuration = true`, CSP/`Permissions-Policy` headers in `next.config.ts`, `dev` bound to `127.0.0.1`, and in-app scrollable `<dialog data-review>` consent UI enforcing redacted field allowlists on proposed SQL.
- **AI providers & credentials**: Hardened `src/app/api/analyst/route.ts` (`charset=utf-8`, bounded stream body, `baseURL` validation outside keyring `try`, keyless Ollama/LM Studio bypass, `AbortSignal` timeouts, Windows 1,280-char keyring check, safe upstream TLS/DNS/redirect classification, HTML captive-portal rejection); `provider.ts` (`GET /models` header purity, `xAI` `max_completion_tokens`, Azure `cognitiveservices`, Custom DNS suffix filtering, expanded `notChat`, independent 5 s error-body read timeout, NVIDIA NIM entitlement 404 detail, hardened `readPlan` `<think>`/brace/finish_reason/SSE error/Anthropic block handling); `client.ts` / WebLLM (`study` enum, separate download timeout, error propagation, fault-isolated `profiles()`).
- **Storage, Windows & agent**: Atomic `clearAllWorkspaceData()` (OPFS deleted post-commit, preserves migration marker), `original()` `storageKey` check, `chats.ts` migration dedupe and corrupt-record isolation, removed fabricated `Unit Price = 25` in `sample-project.ts`, memoized `DatasetProvider` with shared `BroadcastChannel`, `scripts/local.mjs` prints `http://127.0.0.1:3000` with Windows tree-kill fallback and `EADDRINUSE` distinction, `scripts/keyring-smoke.mjs` `try/finally` cleanup, `scripts/prepare-assets.mjs` atomic downloads with timeout, and `offline.ts`/`execute.ts`/`analyze.ts` fixes.
- **Data engine, analytics, charts & exports**: Bounded 2 MiB CSV head-slice preview (no truncated footer/column clipping), deterministic fuzzy duplicate row ordering, worker fatal error propagation, OOXML attribute-order and entity fixes, `cleaning.ts` `Split` remainder and JSON validation, `pipeline.ts`/`research.ts` negative-baseline growth sign (`abs(previous)`), `inference.ts` overflow-safe Welch `df` and clamped p-values, `profiling.ts` `NaN` range check and `EXISTS` NULL-safe fuzzy preview, `chart-option.ts` finite/single-pass extents, `xlsx.ts` OPC `.rels`/case-insensitive dedupe/`General` floats, `pdf.ts` map `geography` registration/`printable()`/image URL validation.
- **UI/UX & cleanup**: Deleted unused `src/components/ui/icon.tsx` and redundant `docs/EXCEL-FIRST.md`; fixed `.bn-bullets`/`.bn-defs`, chat Markdown list/code styling, WCAG 1.4.11 field borders, `.provider-fields`/`.model-picker` label alignment, checkbox vertical alignment, `.vault-unlock` design tokens, `@media print` for `.report-page`, `320×568` split view stacking, drag-drop flicker, collapsed sidebar brand, tab focus restoration, and `ModelPicker` ranking/empty state. Updated `origin` to `https://github.com/satyearth/aiagent-analyst.git`, added `npm run lint` to CI Windows job, and refreshed README with synthetic screenshots.

### Verification results (Windows)

- `npx tsc --noEmit`: 0 errors. `npm run lint`: 0 errors, 0 warnings. `npm run build`: succeeded. `npm audit`: 0 vulnerabilities.
- `npm run test:unit`: **64/64 passed** (including new `tests/unit/security-and-sql.test.mjs`).
- `node scripts/keyring-smoke.mjs` and `npm run test:connection`: passed against real Windows Credential Manager across server restart.
- **Live NVIDIA NIM (via Windows Credential Manager + `/api/analyst`)**: `GET /v1/models` 200 (17 filtered chat models, 126 ms); `nvidia/nemotron-3.5-lightning-30b-a3b` streamed plan 200 (`{"tool":"schema","sql":""}`, 14.4 s) and analytical SQL 200 (`SELECT "region", SUM("sales") FROM dataset GROUP BY "region";`, 27.9 s). `google/gemma-3-4b-it`/`12b-it` returned 404 (entitlement/model unavailable, safe diagnostic surfaced). `nemotron-3.5-bolt-e4b`, `qwen4-35b-a3b`, and `glm-5.3-flash` timed out on NVIDIA's shared serverless endpoint.
- `node tests/run.mjs --all`: **all 15 browser suites passed** (0 unexpected external requests; 7 widths `320–1920` verified).
- `npm run test:bench` (Windows, single synthetic XLSX run): `10,000 rows` (0.25 MB) — Upload->Preview `2,791 ms`, Grid `13 ms`, Clean scan `976 ms`, Dashboard `2,503 ms`; `100,000 rows` (2.47 MB) — Upload->Preview `3,122 ms`, Grid `5 ms`, Clean scan `4,445 ms`, Dashboard `3,030 ms`.

### Still unverified

- Authenticated live completions for non-NIM cloud providers, Ollama/LM Studio live servers, real WebGPU SmolLM2 inference, 1M-row run on this Windows host, physical touch devices, and screen readers.

## 24 December 2026 · Production and provider stabilization

- The local launcher requires a production build matching the checked-out source, detects a busy port, and prints the same build ID shown in Settings. The test exercised a stale build, a duplicate launcher, 11 app routes and a server restart on Linux.
- NVIDIA NIM discovery filters recognized non-chat models without requesting chat completions or sending an authorization header. Other provider changes cover current Together and Azure endpoints, retry delays, and JSON and streamed plan responses. The catalog can still list models without a chat endpoint.
- Settings checks saved credentials by endpoint. Linux Secret Service tests verified replacement, restart reuse and deletion with a mocked NVIDIA provider. Authenticated live responses and the reported Windows timeout remain unverified.
- Monthly churn requires consecutive months. Correlation reads the symmetric matrix from a single DuckDB aggregate and preserves missing values. Statistical input and JSON import checks reject invalid counts earlier. The workspace keeps keyboard focus usable when toggling the sidebar, displays empty-result states, and reuses unchanged table and message rendering. Generated workbook reports now carry Analyst branding.

## 24 December 2026 · Provider connection fixes

- NVIDIA NIM returned HTTP 404 for listed models without a chat endpoint. Discovery now omits recognizable non-chat models and the error names the unavailable model.
- The timeout now measures silence instead of total duration, 504 responses to plans are not retried, and plans allow 4,096 output tokens so reasoning models can finish. The timeout reported on Windows was not reproduced because no NVIDIA key was available.
- The API bridge reports credential-store, missing-key and provider failures separately. Settings checks the OS store for a saved key even when the browser profile has no record of it.
- OpenAI and Azure use `max_completion_tokens`. Together's array-shaped model list, Anthropic's page limit and Gemini's `models/` prefix are handled.
- Mocked: 54 unit tests, the browser provider suite and `npm run test:connection` with the real Linux Secret Service across a server restart.
- Live without a valid key: model listing for NVIDIA NIM, OpenRouter and Hugging Face, plus NVIDIA NIM's 401 and 404 responses. No authenticated completion has been tested.

## 24 December 2026 · Analyst implementation and verification

The local branch `feature/analyst-ai-agent` starts at master `095f926`. Production build and browser verification used Ubuntu, Node 24.22.3, npm 10.8.3 and Chrome for Testing 156.0.8078.47. The sections below record implementation coverage and outstanding acceptance checks.

### Implementation by phase

| Phase | Changes and primary modules |
| --- | --- |
| 1. Baseline | Recorded 15 reference captures, 21 passing unit tests, seven workbook answer keys and a combined-run timeout during draft discard. |
| 2. Workspace | `src/app/page.tsx` opens the browser-only Analyst workspace. `src/features/chat` reuses theme tokens, charts and manual routes. Upload waits for draft removal, optional cleaning and connections require selection, and mobile dates stay together. |
| 3. Providers | `src/lib/ai`, `src/app/api/analyst/route.ts`, `scripts/local.mjs` and provider settings cover 17 presets, discovery or manual selection, connection checks, streamed planning, supported tool calls, retry, cancellation and credentials. See [provider capabilities](PROVIDERS.md). |
| 4. Conversations | `src/lib/storage/chats.ts` and `chat-backup.ts` support catalog history, revision checks, versioned attachments and opt-in project archives. Switching chats aborts pending work. Restored conversations reference newly assigned IDs and versions. |
| 5. Intake | `src/lib/parsing` and `src/features/chat/review.tsx` support XLSX, CSV, TSV, delimited text, JSON arrays, JSON Lines, Parquet and multi-table review. Keep precision-sensitive JSON identifiers and decimals quoted. Original bytes remain available separately. |
| 6. Planning | `src/lib/agent` scopes prior results, validates plans, runs local operations and records evidence. `src/lib/database/select.ts` compiles a restricted SELECT grammar with at most 500 output rows. Chat answers have separate size and row checks. |
| 7. Cleaning | `src/lib/cleaning/pipeline.ts` and `src/features/chat/tools.tsx` support preview, confirmation and derived versions, including joins, pivots, grouping, casts, ordering and window calculations. |
| 8. Analytics | `src/lib/analytics/{research,inference,forecast}.ts` implement 26 studies covering descriptive statistics, inference, regression, customer and growth metrics, seasonality and monthly forecasts. Model selection uses rolling one-step errors. |
| 9. Visualization | `src/lib/charts` and `src/features/chat/result.tsx` render result charts and tables. Dashboard and report turns store pinned snapshots and can refresh into new turns. Manual routes retain interactive filters, workbook exports and PDF. Maps use bundled Natural Earth land and named coordinate fields. |
| 10. Hardening | Import, provider stream and answer size limits, a 1 GiB DuckDB memory setting, versioned WASM paths, cancellation, source checks and response headers. |
| 11. Handoff | README and guides cover Node startup, storage origin, legacy archives, rollback, tests, provider capabilities and key recovery. Windows validation remains open. |

### Security and privacy findings

- Offline analysis requires no account. Provider planning requires review of the destination, question and selected field metadata. The question itself can contain sensitive text. Field-name filtering cannot detect every sensitive value. Model discovery, connection tests and initial WebLLM downloads require network access.
- HTTP plans use structured validation. SQL and study proposals require local confirmation. Calculations and source-row counts come from local engines. A valid plan can still choose the wrong analytical question.
- The Linux Secret Service check used a temporary D-Bus session and a synthetic credential. A second process read and deleted it. The Linux launcher reused a key after a server restart against mocked Ollama and rejected access after deletion. The local bridge requires loopback port 3000. Use a trusted single-user OS account.
- Browser tests with mocked OpenAI covered wrong-passphrase rejection, unlock, deletion, field redaction and pending-request isolation. Browser keys use AES-GCM and PBKDF2. Reload requires unlocking again. An unlocked page is exposed to compromised scripts and extensions. Backups contain readable project data and optional chats. Credentials stay outside project backups.
- npm audit reported zero known vulnerabilities. The clean installation warned about ESLint 9 support. The workbook suite deliberately requests the retired SQL editor route and asserts HTTP 404.

### Performance

Single synthetic XLSX runs in milliseconds. The VM also ran regression workloads. Differences between runs do not establish a speedup.

| Build | Rows | Upload to Preview | Grid | Cleaning scan | Dashboard |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 10,000 | 5,202 | 26 | 3,371 | 23,467 |
| Analyst | 10,000 | 5,098 | 11 | 2,122 | 6,499 |
| Baseline | 100,000 | 16,336 | 41 | 34,004 | 17,391 |
| Analyst | 100,000 | 8,705 | 23 | 15,461 | 10,712 |
| Analyst | 1,000,000 | 32,409 | 52 | 77,768 | 14,015 |

The opt-in million-row case used a five-column 24.55 MB synthetic workbook. Generation took another 30,835 ms. Peak sampled sum of child-process resident memory was 3,791 MiB including shared pages counted per process. This covers one input shape. The benchmark checks navigation and rendering readiness. The separate workbook oracles check numerical correctness.

### Verification record

- Clean copy with npm ci, production build and npm run test:all passed 46 unit tests, mocked provider and chat checks, draft refinement, six-width workspace layout, both unchanged workbooks, seven answer keys, dataset isolation and restart, real workbook, Messy 500, sales, security and backup, and intelligent workbook. The browser runner recorded zero unexpected external requests. Synthetic provider calls were intercepted.
- After the clean copy was made, the sole application delta was startup and busy-state handling in `src/features/chat/workspace.tsx`. The final production build, TypeScript, ESLint, 46 unit tests and git diff whitespace check passed. The expanded suites ran separately on this build using `--provider`, `--chat-isolation`, `--transform`, `--analyst` and `--refinement`. All passed. The isolation test uses the real Attach button to wait for cancellation cleanup. The chart test waits for the rendered category label.
- Chat checks covered 465 and 900 totals in separate conversations, restored draft isolation, same-name CSVs with totals 17 and 42, conflicting updates from a second tab, original byte equality, Parquet reimport, manual Preview, six chat widths from 320 to 1920 px, derived data, pinned dashboard/report agreement after reload, project and conversation restore, maps and JSON, CSV, XLSX and PNG downloads.
- All 26 study workflows rendered results. Selected numerical checks covered mean 12.5, sample variance 50, a basket count of 12, seasonality, two-predictor coefficients and R² within 1e-8, inference references and rolling forecast evaluation. Transformation checks compared rank, normalization, standardization, cumulative sum, percentage change, month start, sorting and filtering to expected values.
- HTTP verification used 16 synthetic contracts. WebLLM received a schema check. Browser OpenAI and launcher Ollama tests used mocks. Live provider tests and real WebGPU inference remain open.

### Remaining acceptance work

- Windows Node startup, Edge, keyring and reboot persistence require a Windows host. Physical touch devices, screen readers and full keyboard and zoom coverage remain unverified. The original intermittent discard timeout did not recur in the passing checks. Its exact cause remains uncertain.
- Cloud model compatibility, tool support, discovery and CORS vary. Live checks require authorized endpoints and credentials. The browser fallback requires a passphrase on reload. The local launcher requires an unlocked compatible OS store for system keys.
- Offline language support is bounded. Provider streaming reports planning progress. Dashboard and report saves are pinned conversation snapshots. Multiple regression accepts two predictors. Monthly forecasts need nine consecutive observations, with seasonal comparison from 24. Maps require coordinates. Independent numerical checks cover selected cases. Exhaustive method-by-method edge cases, migration fault injection and repeated performance medians remain open.

---

## 24 December 2026 · Stabilization, security audit and release readiness

Final review pass on `feature/analyst-ai-agent`. Same environment as above (Ubuntu, Node 24.22.3, Chrome for Testing 156).

### Fixes applied

- `scripts/local.mjs`: removed invalid TypeScript-only syntax; signal forwarding now forwards SIGINT/SIGTERM to the production server and exits after the server stops. Verified on Linux: HTTP 200 while running, interrupt terminates both processes.
- `src/lib/cleaning/pipeline.ts` and `cleaning.ts`: replaced `GROUP BY ALL` with explicit grouping (DuckDB-Wasm `_setThrew` failure eliminated).
- `src/features/chat/chat.css`: removed duplicate and empty rules; normalized composer/sidebar spacing.
- `src/components/landing/`: removed the retired marketing landing directory.
- `vercel.json`: removed the unused deployment configuration (local security headers already come from `next.config.ts`).
- Documentation: `AGENTS.md` rewritten for the Analyst layout; `TESTING.md` gained the study-edge suite and CI notes; the pre-2026-12-24 changelog below was compressed into a verified summary. `PROVIDERS.md` records per-provider verification status.

### Independent numerical validation

`tests/e2e/study-edges.mjs` validates the statistical engine against scipy 1.15.3/numpy 2.2.6 references computed independently on a dataset with missing values: distribution moments (n 4, excluded 2, mean/median 25, sample variance 166.66666666666666, sd 12.909944487358056, quartiles 17.5/32.5, skew 0, bias-corrected excess kurtosis -1.2), one-sample t (3.872983346207417, p 0.030466291662170977, CI 4.457397432391211-45.54260256760879), Welch A/B (t -0.7071067811865475, df 2), ANOVA (F 0.5, eta-squared 0.2), linear regression (slope 7, intercept -3, R2 0.98, r 0.9899494936611665) and grouped totals/frequencies. Error paths verified in-browser: constant columns, non-numeric and non-date inputs, sparse chi-square cells, gapped and short monthly series. Skew/kurtosis use the bias-corrected sample definitions matching DuckDB.

### New checks

- 49 unit tests (was 46): inference/forecast input rejection, provider retry policy (429 retried once, 500 not retried, pre-aborted signal rejects), fragmented SSE plan parsing and oversized-event rejection.
- `.github/workflows/ci.yml`: Linux job (install, TypeScript, ESLint, build, unit, browser regression) and Windows job (install, build, unit, Credential Manager write/read/delete round trip via `scripts/keyring-smoke.mjs`, browser layout check). The workflow file is valid YAML but has not executed — no push without approval.
- Upload-discard timeout investigation: three consecutive `--refinement` runs plus `--isolation` passed after the draft-persistence fix. The original timeout did not recur; its exact original cause remains uncertain.

### Clean-copy verification (exact final source)

Fresh copy, `npm ci` (0 vulnerabilities), production build, TypeScript, ESLint, 49 unit tests, then the complete browser regression: all 13 suites passed (mock-provider, study-edges, chat-isolation, transform, analyst, refinement, workspace-layout, dataset-isolation, real-workbook, messy-500, sales, security-and-backup, intelligent-workbook) including all seven answer-key workbooks, with zero unexpected external requests. The only console message is the intentional retired-route 404 assertion. Regenerated previews confirm correct light and dark rendering.

### Still open

Windows runtime, live provider calls, WebGPU inference, physical devices and screen readers remain unverified in this environment. These require user-owned environments or credentials.

## Historical AnalysisLab milestones (pre-2026-12-24, summarized)

These entries record the earlier Excel-first application that Analyst was built from. File paths and module names below describe the product as it existed then; several were superseded by the 2026-12-24 redesign (for example the marketing landing page and the retired SQL editor route). The summaries preserve the verified outcomes.

- **Foundation (2026-11)**: Repository foundation, workspace shell, light/dark theme, local import and preview, projects, cleaning studio, analytics, SQL editor, dashboard builder, assistant, reports, and project backup/restore were implemented and verified in the browser.
- **Design system batches (2026-11)**: Four verified batches delivered the shared light/dark design system, Excel-style preview, advanced cleaning studio, Power BI-style dashboard builder, SQL workbench and assistant, ending with a messy-retail demo and full offline E2E verification.
- **Import overhaul and Phase 1 catalog (2026-11)**: Import studio gained twelve source types with auto-detection; the shared catalog moved to IndexedDB v3 with project pipelines, import history and dataset lineage metadata; data preview, profiling, cleaning, transformation and modeling milestones were verified.
- **Modules 7-12 (2026-11)**: Analytics (business templates, statistics, forecasting, scenarios), SQL Studio, Visualization Studio, Dashboard Builder, AI Assistant and Reports/Export were completed through their P0-P2 milestones with offline verification.
- **UI redesigns (2026-11/12)**: Two application-wide redesigns established the warm stone and obsidian palette, Geist typography, text-only wordmark, stroke icon family, grouped sidebar navigation and shared spacing tokens, verified across desktop, tablet and mobile widths in both themes.
- **Beginner-first workflow (2026-12-07)**: The four-operation Excel-first workflow (Upload, Clean, Preview, Dashboard) replaced the module navigation. Intelligent workbook analysis reconciled all seven synthetic answer-key workbooks and the Messy 500 case against independently recalculated openpyxl references. Dataset and workbook isolation defects were fixed and verified.
- **Architecture consolidation (2026-12-07/08)**: The repository moved to the feature-oriented layout (src/features/, src/lib/ engines) that Analyst still uses. Milestones added data-source selection, dedicated Excel upload, full-screen workbook preview, integrated cleaning, optional browser-local WebLLM intelligence and cleaned-version comparison.
- **Rebrand (2026-12-20)**: The application was renamed AnalysisLab; backups adopted the .analysislab.zip manifest while retaining compatibility with Cleanlytics v1 archives, browser databases and theme keys.

The detailed pre-2026-12-24 entries were removed during documentation simplification. The verified 2026-12-24 implementation record above is the current reference.
