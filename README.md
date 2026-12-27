# Analyst

Your Personal AI Data Analyst. Analyst is a local-first conversational workspace for analyzing spreadsheets and structured datasets, cleaning messy tables, running validated SQL queries, exploring statistics, building interactive visualizations, and exporting reports directly in the browser.

Source repository: [github.com/satyearth/aiagent-analyst](https://github.com/satyearth/aiagent-analyst)

## Features

- **Conversational data analysis**: Ask natural-language questions offline or through an optional AI planner, inspect evidence and generated SQL, pin snapshots, and keep independent history and datasets per chat.
- **Local ingestion and versioning**: Import XLSX, CSV, TSV, delimited text, JSON arrays, JSON Lines, and Parquet with multi-table selection, formula-cache awareness, lossless original retention, and derived child versions with undo/recovery.
- **Cleaning and transformations**: Standardize text, dates, and types; deduplicate; handle missing values and outliers; filter, sort, group, pivot, join, rank, normalize, compute cumulative sums and percentage changes with before/after review.
- **SQL, statistics, and business analytics**: Execute read-only SELECT queries in DuckDB-Wasm (capped at 500 output rows in chat), run 26 statistical and business studies (descriptive stats, inference, regression, A/B testing, Pareto, churn, seasonality, rolling forecasts), and use the guided Excel workflow (`Upload -> Preview -> Clean -> Dashboard -> Report`).
- **Visualizations and exports**: Render interactive Apache ECharts visuals (including offline coordinate maps using bundled Natural Earth land polygons), filter dashboards and reports consistently, and export formula-safe CSV/TSV, XLSX, JSON, Parquet, PNG, PDF, and project ZIP backups.
- **Responsive light and dark interface**: Built on the FigCraft warm-stone and botanical sage design system with **Inter**, **Source Serif 4**, and **JetBrains Mono**, collapsible sidebar (`Ctrl K` search), keyboard-accessible controls, and desktop/tablet/mobile layouts.

## Screenshots

![Analyst welcome screen](docs/screenshots/welcome.png)

![Conversation with chart and table](docs/screenshots/conversation.png)

![Dashboard analysis results](docs/screenshots/analysis.png)

![AI provider and storage settings](docs/screenshots/settings.png)

![Dark mode workspace](docs/screenshots/dark.png)

![Mobile layout](docs/screenshots/mobile.png)

## Installation

Prerequisites: Node.js 24 with npm, and a current Chromium-based browser (Chrome or Edge). On Windows PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`.

```sh
git clone https://github.com/satyearth/aiagent-analyst.git
cd aiagent-analyst
npm ci
npm run build
```

## Usage

Start the local server with OS credential-store support:

```sh
npm run local
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Keep the same browser profile, scheme, host (`127.0.0.1`), and port (`3000`) across upgrades—switching between `localhost` and `127.0.0.1` switches browser storage. Stop the server with `Ctrl+C`.

- **Without OS keyring access**: run `npm start` (production loopback server on `127.0.0.1:3000`).
- **Development**: run `npm run dev` (binds `127.0.0.1:3000`).
- **Updating**: stop the running server before pulling changes, run `npm ci && npm run build`, then start `npm run local`. The launcher verifies the build matches the checked-out source and prints the build ID shown under Settings.
- **Excel workflow**: select **Open Excel workspace** from the home screen (or `/sources`) to follow `Upload -> Preview -> Clean -> Dashboard -> Report`. Download the original workbook to preserve formatting and formulas; regenerated Excel exports contain values.
- **Chat prompts**: attach a file and try `Show schema`, `Check quality`, `Summarize`, `chart total revenue by month`, `dashboard`, `report`, or a read-only `SELECT ... FROM dataset` query.

### Verification commands

```sh
npx tsc --noEmit
npm run lint
npm run build
npm run test:unit
npm run test:connection
npm run test:all
```

`npm run test:connection` requires a completed production build, a free port `3000`, and an unlocked OS credential store. Set `BROWSER_EXECUTABLE` if Edge is unavailable.

## AI Providers

Analyst works completely offline by default. Optional AI planning supports 17 presets in Settings:

- **Cloud APIs**: OpenAI, Anthropic, Google Gemini, NVIDIA NIM, DeepSeek, xAI, Groq, Mistral, OpenRouter, Together AI, Cerebras, Hugging Face, and Azure OpenAI.
- **Local and custom**: Ollama, LM Studio, WebLLM (in-browser SmolLM2-360M-Instruct via WebGPU), and Custom HTTPS OpenAI-compatible endpoints.

Configure a provider in **Settings**: choose a provider, enter your API key (when required), click **Refresh models** or type a model ID, click **Test connection**, then click **Save and use**. Click **Use offline** at any time to disable external planning. See [docs/PROVIDERS.md](docs/PROVIDERS.md) for per-provider verification status, CORS notes, OS keyring limits, and recovery steps.

## Technology Stack

Next.js 16 (App Router), React 19, TypeScript (`strict`), Tailwind CSS v4, DuckDB-Wasm, Apache ECharts, `read-excel-file`, `fflate`, `idb`, `jspdf`, `jstat`, `simple-statistics`, `zod`, `@napi-rs/keyring`, and `@mlc-ai/web-llm`.

## Privacy and Security

- **Local execution**: File parsing, DuckDB-Wasm SQL, cleaning, statistics, charting, and exports run inside your browser. Once built, offline analysis requires only the local server and browser.
- **Explicit consent**: External AI planning sends only your question and bounded, redacted column metadata after you approve the in-app consent dialog. Raw files, filenames, and rows are never uploaded automatically. AI output selects or proposes operations; calculations run locally in DuckDB-Wasm.
- **Credential storage**: Under `npm run local`, API keys are stored in Windows Credential Manager or Linux Secret Service (never in `localStorage` or project backups). Encrypted browser-vault fallback uses AES-256-GCM with PBKDF2-SHA-256 (600,000 iterations, minimum 12-character passphrase, 15-minute in-memory unlock).
- **Backups and compatibility**: Settings exports a project ZIP (optionally including conversations whose sources belong to current versions in that folder). Keep ZIP backups private—they contain readable data and omit API credentials. Restore creates a separate project with fresh IDs and reads legacy Analyst, AnalysisLab, and Cleanlytics v1 archives.
- **Known limits**: Each JSON file is capped at 32 MiB, 1,000 fields, and 2 million cells; upload batches and backup archives are capped at 512 MiB; browser-vault passphrases cannot be recovered if lost; Excel formulas use cached values rather than re-evaluating expressions.

[Architecture](docs/ARCHITECTURE.md) · [Providers](docs/PROVIDERS.md) · [Testing](docs/TESTING.md) · [Progress](docs/PROGRESS.md)
