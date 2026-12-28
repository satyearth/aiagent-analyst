# Analyst

A local-first AI data analyst for conversational data analysis, data cleaning, SQL queries, statistics, interactive visualizations, and reporting.

## Features

- Ask questions about datasets using offline analysis or an optional AI planner.
- Import CSV, TSV, Excel, JSON, JSON Lines, and Parquet files.
- Clean, transform, join, group, and version datasets with undo support.
- Run read-only SQL and 26 statistical and business studies.
- Build interactive charts, dashboards, reports, and export results.
- Connect 17 optional AI provider presets with persistent credential storage.

## Screenshots

![Welcome screen](docs/screenshots/welcome.png)

![Conversation](docs/screenshots/conversation.png)

![Analysis dashboard](docs/screenshots/analysis.png)

## Quick Start

Requires Node.js 24, npm, and a current Chromium-based browser.

```sh
git clone https://github.com/satyearth/aiagent-analyst.git
cd aiagent-analyst
npm ci
npm run build
npm run local
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Keep the same browser profile, host, and port to retain browser storage. Press Ctrl+C to stop the server.

On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`. Use `npm start` if OS credential-store access is unavailable. After updating, run `npm ci` and rebuild before restarting.

## Usage

1. Upload a dataset or open the Excel workspace.
2. Review the schema, data quality, and summary.
3. Ask a question or choose an analysis, cleaning operation, or SQL query.
4. Review results and export charts, datasets, dashboards, or reports.

Example: *Show monthly revenue, growth, and the top-performing products.*

## AI Providers

OpenAI, Anthropic, Google Gemini, NVIDIA NIM, DeepSeek, xAI, Groq, Mistral, OpenRouter, Together AI, Cerebras, Hugging Face, Azure OpenAI, Ollama, LM Studio, WebLLM, and custom OpenAI-compatible endpoints.

Open **Settings** to configure a provider, refresh models, test the connection, and save. Offline analysis does not require an API key.

## Technology Stack

Next.js · React · TypeScript · Tailwind CSS · DuckDB-Wasm · Apache ECharts

## Privacy and Security

Analysis and file processing run in the browser. External AI planning requires consent and sends the question and bounded, redacted metadata, not raw files or rows. API keys use the OS credential store with the local launcher or an encrypted browser vault fallback. Keep exported backups private; they contain readable data but omit credentials.

SQL chat results are capped at 500 rows. JSON files are limited to 32 MiB, 1,000 fields, and 2 million cells; upload batches and backups are limited to 512 MiB. Excel formulas use cached values.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [AI providers](docs/PROVIDERS.md)
- [Testing](docs/TESTING.md)
- [Project progress](docs/PROGRESS.md)
