# Module 11 — AI Assistant

The Smart Assistant route is `/workspace/smart-assistant`. It upgrades the existing rule-based & optional WebGPU WebLLM assistant strictly inside the browser by reusing DuckDB-Wasm (`sql-run.ts`), SQL validation (`validateSql`), cleaning previews/snapshots (`cleaning.ts`), Module 7 analytical techniques & forecasts (`module7-forecast.ts`, `module7-techniques.ts`), Module 7 Data Model queries (`modeling.ts`), Module 8 saved SQL (`Dataset.queries`), Module 9 visualizations (`visualization-config.ts`, `chart-renderer.ts`), Module 10 dashboards (`dashboard-engine.ts`), and IndexedDB/OPFS persistence (`catalog.ts`, `backup.ts`).

## Implementation and verification checklist

### P0 — Core Data Assistant
- [x] Professional chat interface with named conversation threads: history list, new chat, rename, search, delete chat, copy response/SQL, delete message, and regenerate.
- [x] Natural-language questions about active datasets, columns, statistics, trends, and business metrics.
- [x] Context-aware follow-up questions (top-N adjustment, breakdown/group-by, metric switching, chart type override, SQL explanation) with dataset & version awareness.
- [x] Natural language to validated, read-only DuckDB SQL (`SELECT`/`WITH` with quoted identifiers and `execute()` limits).
- [x] Display generated SQL, bounded results, structured explanations, and clear execution errors.
- [x] Automatic chart recommendations and rich rendering via Module 9 (`ChartRenderer` + `newVisualization`) across chart types.
- [x] Deterministic rule-based engine functioning completely offline with zero AI model downloads.
- [x] Schema-driven suggested questions based on actual dataset columns.
- [x] Local conversation persistence and browser restart recovery (`Project.assistantConversations` + `Dataset.conversation` backwards compatibility).
- [x] Progressive status updates / streaming responses, progress indicators, cancellation (`AbortController` / worker terminate), and retry/regenerate.

### P1 — Intelligent Analytics
- [x] Reuse Module 7 statistical summaries, correlations, trend analysis, forecasting (`readForecastSeries` / `forecast`), clustering/anomaly techniques (`runTechnique`), comparisons, and segmentation.
- [x] Explain trends, correlations (explicitly distinguishing correlation vs causation), anomalies, distributions, and KPIs using actual calculated evidence.
- [x] Recommend data cleaning and transformation steps with non-destructive inline previews (`review()`) and explicit `confirm()` before creating a cleaned snapshot (`snapshot()`).
- [x] Generate calculated measures & validated formulas (`compileMeasureExpr`) with explicit confirmation to save to dashboard measures.
- [x] Generate complete multi-widget dashboards via Module 10 `generateSmartDashboard()` with preview and explicit save confirmation.
- [x] Support related Data Model tables (`project.model`), saved SQL queries (`data.queries.saved`), derived datasets, and calculated measures.
- [x] Explain generated SQL queries, analytical methods, and chart recommendations.
- [x] Save generated charts, queries, insights, and dashboards directly into Modules 8, 9, and 10.
- [x] Provide ten domain-specific question libraries (`Sales`, `Finance`, `Human Resources`, `Marketing`, `E-commerce`, `Education`, `Healthcare`, `Inventory`, `Supply Chain`, `Customer Analytics`) adapted to active dataset columns.

### P2 — Local AI Engine
- [x] Upgraded WebLLM worker (`model.worker.ts`) supporting compatible local models, WebGPU feature/buffer checks, and storage quota estimation.
- [x] Model selection, download progress telemetry, cancellation, cache inspection/clearing, and storage estimates.
- [x] Clear disclosure separating public CDN model-weight asset downloads from 100% browser-local dataset processing.
- [x] Seamless automatic deterministic fallback if WebGPU is unavailable or model loading/inference fails.
- [x] Structured AI output parsing and tool calling validated by strict Zod schemas (`assistant-schema.ts`).
- [x] Validated tool actions for SQL queries, Module 7 analytics/forecasting, Module 9 charts, Module 10 dashboards, and cleaning previews.
- [x] Bounded multi-step analytical execution (`max 3 steps`) with visible step trace.
- [x] Conversation context management with configurable turn limit and deterministic compact summary.
- [x] Evidence references recording dataset name, version/row count, filters, SQL/calculations, and bounded sample facts.
- [x] Clear separation of **Calculated Facts**, **Interpretation**, and **Limitations & Uncertainties**.
- [x] Configurable response detail (`concise` / `detailed`), language (`en` / `hi` / `bilingual`), and analytical preferences.
- [x] English and Hindi question understanding (Devanagari & transliterated terms) and response localization, with documented limitations.

### AI Safety & Privacy
- [x] Zero API keys, external inference APIs, backend servers, or user dataset telemetry.
- [x] Explicit user opt-in before downloading model weights.
- [x] Dataset schemas and cell values wrapped strictly as untrusted JSON data; strip/block prompt-injection directives.
- [x] Validate all generated SQL, formulas, chart configs, and tool payloads before execution (`validateAssistantAction`, `execute()`, `compileMeasureExpr`).
- [x] Preserve SQL restrictions (read-only `SELECT`/`WITH`, no external reads/writes, single statement).
- [x] Never automatically modify or delete source datasets; require explicit confirmation for cleaning snapshots, saved measures, dashboard pins, or project changes.
- [x] Never fabricate metrics, calculations, citations, or unverified tool actions; explicitly clarify correlation ≠ causation.
- [x] Enforce context length, result row, token, and step-count limits with safe recovery from worker/model crashes.

### Verification
- [x] Pass `--module11-core`, `--module11-analytics`, `--module11-safety` in Microsoft Edge and Playwright Chromium (`external === []`).
- [x] Pass `npm run lint`, `npm run build`, `npm audit`, and existing `--delivery`, `--security`, `--upgrade` regressions.

## Verification Results & Known Limitations

- **Microsoft Edge (offline, `external === []`)**: `--module11-core`, `--module11-analytics`, `--module11-safety` (plus `--delivery`, `--security`, `--upgrade`) passed after final edits (`0` horizontal overflow on `390×844` dark mobile, desktop `1280×800` verified).
- **Playwright Chromium (`chromium-1248`, offline)**: `--module11-core`, `--module11-analytics`, and `--module11-safety` passed.
- **Build & Audit**: `npm run lint`, `npm run build`, and `npm audit` (`0` vulnerabilities) passed.
- **Model & Language Limitations**:
  - Live WebGPU model weight downloads (tested previously under `--webllm` when WebGPU hardware is enabled) depend on browser `navigator.gpu` adapter support, sufficient GPU buffer limits (`maxStorageBufferBindingSize`), and multi-hundred-MB local storage quota; headless CI profiles without WebGPU seamlessly activate the deterministic SQL fallback.
  - Compact local models (`SmolLM2-360M` / `1B`–`1.5B`) have bounded grammar-constrained SQL generation capabilities and limited free-form Devanagari fluency; deterministic Hindi intent mapping + bilingual templates provide predictable offline Hindi support for analytical intents (`औसत`, `कुल`, `शीर्ष`, `अद्वितीय`, `रुझान`, `सहसंबंध`, `सारांश`, `सफाई`, `पूर्वानुमान`, `डैशबोर्ड`), while custom ad-hoc predicates should be written in SQL Editor.
