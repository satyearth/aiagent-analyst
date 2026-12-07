# Cleanlytics

**Privacy-first, browser-native Excel and CSV analytics — Upload, Clean, Preview, and Dashboard running 100% inside your browser.**

Cleanlytics turns messy `.xlsx` workbooks and `.csv` files into clean spreadsheets, verified key metrics, interactive charts, and downloadable Excel, CSV, PDF, and PNG deliverables with **zero servers, zero accounts, zero API keys, and zero dataset uploads**.

---

## Core Capabilities

- **Upload (`/upload`)**: Drag-and-drop multi-sheet `.xlsx` workbooks and `.csv` files (`UTF-8`, `UTF-16`, `Windows-1252`), automatically detecting offset/multi-row headers, side-by-side or stacked worksheet regions, and helper/summary blocks, with explicit sample-data loading (`Try sample data`).
- **Clean (`/clean`)**: Plain-language issue detection across formatting, whitespace, duplicates, casing consistency, numeric/date normalization, outlier checks, and safe cross-sheet relationships, keeping destructive fixes confirmation-gated and original files immutable with undo/redo snapshots.
- **Cleaned Data (`/preview`)**: Full-width virtualized Excel-style grid with sticky headers and row numbers, column resize, search, sort, filters, inline cell editing, Original vs. Cleaned diff highlights, and formula-safe `.xlsx` / `.csv` exports.
- **Dashboard (`/dashboard`)**: Automatic business and generic analytics computed in DuckDB-Wasm, live date/category filtering, Apache ECharts visualizations, plain-language insights, chart customization persisted locally, and one-click `.pdf`, `.png`, `.xlsx`, and `.csv` downloads.
- **My Files (`/files`) & Settings (`/settings`)**: Project-isolated workbook management, unfinished draft recovery, `.cleanlytics.zip` backup/restore validated by `zod`, storage diagnostics, and Light / Dark / System themes.

---

## Architecture

```text
src/
├── app/                     # Next.js App Router pages (/, /upload, /clean, /preview, /dashboard, /files, /settings, /workspace redirect)
├── components/
│   ├── landing/             # Marketing landing page sections, preview, and theme toggle
│   ├── layout/              # Minimal horizontal AppShell with 4-stage workflow indicator
│   └── ui/                  # Brand mark, SVG icons, chart wrapper, dialogs, page headers, workbook tabs
├── features/                # Feature modules: upload, cleaning, spreadsheet, dashboard, files, settings
├── hooks/                   # Shared React hooks (async resource loader)
├── lib/
│   ├── analytics/           # Semantic field/domain classification, quality checks, multi-table BI calculations
│   ├── charts/              # ECharts themes, option builders, and offscreen PNG/PDF canvas rendering
│   ├── cleaning/            # DuckDB SQL cleaning steps, profiling, pipelines, and inline grid edits
│   ├── database/            # DuckDB-Wasm worker lifecycle, local SQL identifiers, expression allowlist
│   ├── exports/             # Streaming XLSX (fflate), jsPDF reports, formula-safe CSV downloads
│   ├── parsing/             # CSV/TSV/TXT decoding, quote-aware record splitting, 2D worksheet region detection
│   ├── storage/             # IndexedDB v4 catalog, OPFS binary persistence, ZIP backup/restore, sample loader
│   └── utils/               # UI SVG icon paths
├── providers/               # Client dataset/project state provider
├── styles/                  # Design tokens, landing globals, and app workspace styles
└── types/                   # Shared TypeScript data & profiling contracts
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/EXCEL-FIRST.md](docs/EXCEL-FIRST.md) for architecture details and privacy invariants.

---

## Local Setup & Scripts

```bash
npm install
npm run dev          # Stages DuckDB assets via scripts/prepare-assets.mjs and starts dev server
npm run lint         # ESLint check
npm run build        # Stages DuckDB assets and builds webpack production bundle
npm run start        # Serves production build
```

### Verification & Testing

```bash
npm run test:unit       # Fast Node unit tests (CSV/encoding/parsing, worksheet region detection, security helpers)
npm run test:e2e        # Core end-to-end Playwright suite (dataset isolation & real-world workbook)
npm run test:isolation  # Multi-file dataset isolation, reload recovery, and sample switching
npm run test:workbook   # Real-world workbook regression against answer key & Light/Dark screenshots
npm run test:bench      # 10K / 100K / 1M row spreadsheet & dashboard performance benchmark
npm run test:all        # Run unit tests + all Playwright integration and e2e suites
```

See [docs/TESTING.md](docs/TESTING.md) for test prerequisites and offline network blocking guarantees.
