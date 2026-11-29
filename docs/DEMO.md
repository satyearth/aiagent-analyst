# Cleanlytics — 3-Minute Live Demo Script

**Core message:** Full Power BI-style data preparation, SQL, interactive dashboards, local AI, and PDF/XLSX/backup exports—running 100% inside the browser with zero server uploads.

---

### 0:00 – 0:25 | Landing & Guided Sample Launch
1. Open `/` (`Cleanlytics` landing page), highlight the **Local only** privacy promise, and click **Start Analyzing** (`/workspace`).
2. On **Overview**, point out the 5-step guided workflow and click **Launch guided sample project**.
3. Show that Cleanlytics immediately ingests `/samples/retail-sales.csv` into DuckDB-Wasm + OPFS, builds two interactive dashboards, a saved SQL query, and a live Executive Summary report.

### 0:25 – 0:55 | Data Preview & Cleaning Studio
1. Open **Data Preview** (`/workspace/data-preview`) — filter by column (`Product`), sort natively by `Revenue`, and point out DuckDB-backed pagination + local export controls (`CSV`, `XLSX`, `JSON`, `Parquet`).
2. Open **Cleaning Studio** (`/workspace/cleaning-studio`) — show live DuckDB quality score, duplicate/null/IQR outlier diagnostics, preview a transform, apply a Parquet snapshot, and demonstrate non-destructive **Undo / Redo** version branching.

### 0:55 – 1:30 | Analytics & Restricted SQL Editor
1. Open **Analytics** (`/workspace/analytics`) — change chart type/aggregation, apply a category or date filter, and inspect computed quartiles, Pearson correlation, and IQR outliers.
2. Open **SQL Editor** (`/workspace/sql-editor`) — run the saved `"Revenue by region & product"` query, switch between Table and Bar chart view, and show how mutation/external-access queries (e.g., `DROP TABLE` or `read_csv('https://...')`) are blocked.

### 1:30 – 2:10 | Interactive Dashboard Builder
1. Open **Dashboard Builder** (`/workspace/dashboard-builder`) — drag/resize a widget on the Gridstack canvas.
2. Click a region bar to demonstrate **Cross-filtering** across sibling KPI/chart widgets, switch click mode to **Drill down** to drill from `Region` into `Product`, and toggle **Presentation mode**.

### 2:10 – 2:40 | Smart Assistant (Rule-Based + Optional WebGPU AI)
1. Open **Smart Assistant** (`/workspace/smart-assistant`) — ask `"Top 1 region by sales"` and `"Chart sales by region"` using the instant zero-download rule-based engine (or load the cached WebGPU `SmolLM2-360M` model if on a WebGPU machine).
2. Click **Add dashboard chart** (confirm) to pin the generated SQL chart straight into Dashboard Builder.

### 2:40 – 3:00 | PDF Reports, Project Backup & Settings
1. Open **Reports** (`/workspace/reports`) — open `"Retail Executive Summary"` and click **Download PDF** to generate a multi-section client-side PDF with embedded ECharts graphics.
2. Open **Projects** (`/workspace/projects`) — click **Export backup (.zip)** to download a self-contained `.cleanlytics.zip` archive.
3. Open **Settings** (`/workspace/settings`) — toggle Dark theme and show local OPFS/IndexedDB storage metrics and zero-exfiltration disclosure.
