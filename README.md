# Cleanlytics

Cleanlytics analyzes Excel workbooks in your browser. Open an `.xlsx` file, inspect the sheets, review cleaning suggestions, explore the dashboard and download a PDF report.

**Upload → Preview → Clean → Dashboard → Report**

- Choose which changes to approve or continue with the original data.
- Filter dashboard figures and carry those selections into the report.
- Download the original workbook to retain formulas and formatting. Regenerated Excel files contain values and headers.

Workbooks stay in local browser storage. Clearing site data removes saved projects, so keep separate copies of important files. No account or API key is required. Optional local AI requires a model download.

## Run locally

Use Node.js 24 and npm. From the repository root run

```sh
npm ci
npm run build
npm start
```

Open [localhost:3000](http://localhost:3000). For development, use `npm run dev`. The build and development scripts prepare local DuckDB assets. Initial setup requires network access for packages and uncached assets.

## Verify

```sh
npm run lint
npx tsc --noEmit
npm run test:all
```

Build first. Browser tests default to Microsoft Edge. Set `BROWSER_EXECUTABLE` to use a local Chromium executable.

[Workbook guide](docs/EXCEL-FIRST.md) · [Architecture](docs/ARCHITECTURE.md) · [Testing](docs/TESTING.md) · [Progress](docs/PROGRESS.md)
