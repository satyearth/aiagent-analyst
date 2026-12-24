# Analyst — Your Personal AI Data Analyst

Open a conversation, attach files or choose saved data. Try `Show schema`, `Check quality`, `total sales by region` or `SELECT count(*) FROM dataset`. Use Data tools to choose statistical methods or preview transformations before creating a child version. Ask for `dashboard` or `report` to save a pinned snapshot. Refresh creates another snapshot. The manual Excel workflow is available from the workspace.

## Run locally on Windows or Linux

Install Node.js 24 with npm. Open PowerShell or a Linux terminal in the repository root and run

```sh
npm ci
npm run build
npm run local
```

On Windows, use `npm.cmd` if PowerShell blocks npm.ps1. The launcher binds to 127.0.0.1 on port 3000. Open [localhost:3000](http://localhost:3000) in a current Chrome or Edge profile. Keep the same browser profile, scheme, host and port when upgrading. Switching between localhost and 127.0.0.1 switches storage. Stop with Ctrl+C. Run `npm run local` again to reopen. Setup requires the package registry and build assets. Once built, offline analyses need only the local server and browser. No Devin service is required.

When updating, stop the running process before pulling and rebuilding. The launcher rejects stale builds and prints the build ID, which also appears under Privacy in Settings. Use `npm start` for the ordinary loopback production server without keyring access or `npm run dev` during development.

## Files, privacy and recovery

- Attach XLSX, CSV, TSV, delimited text, JSON arrays, JSON Lines or Parquet. Review multi-table selections. Quote precision-sensitive JSON identifiers and decimals. Nested objects become JSON text. Each JSON file is limited to 32 MiB, 1,000 fields and two million cells. Upload batches are capped at 512 MiB. Available memory can impose lower limits.
- Deterministic analysis works offline without an account. Workbooks, SQL execution and calculations stay in the browser. Optional planning sends the question and a bounded field list after confirmation. Review the payload for sensitive content, including text you typed. Model discovery and connection testing contact the selected provider. Requests can incur provider charges.
- Settings exports a project ZIP. Select the conversation checkbox to include chats and pinned snapshots whose sources all belong to current versions in that folder. Mixed-project and stale conversations are excluded. Keep archives private. They contain readable data. Provider credentials and session drafts are separate.
- Back up each project and keep original files before moving profiles or rolling back. Restore creates a separate project with fresh identifiers. Analyst reads AnalysisLab and Cleanlytics v1 backups. Older releases may reject Analyst archives. To roll back, use the previous build with a pre-upgrade backup in a separate browser profile.
- Download original workbooks to preserve formulas and formatting. Regenerated workbooks contain values. Excel formulas use cached results. Dashboard filters carry into Report.

## Optional AI

Choose a provider in Settings. Refresh models or enter a model ID, test the connection, then save. Use Offline to stop planning through a provider. See the [provider and credential guide](docs/PROVIDERS.md) for OS requirements, limits and reset instructions.

## Verify

After building, set BROWSER_EXECUTABLE to a local Chromium binary if Edge is unavailable.

```sh
npm run lint
npx tsc --noEmit
npm run test:all
```

[Workbook guide](docs/EXCEL-FIRST.md) · [Architecture](docs/ARCHITECTURE.md) · [Testing](docs/TESTING.md) · [Progress](docs/PROGRESS.md)
