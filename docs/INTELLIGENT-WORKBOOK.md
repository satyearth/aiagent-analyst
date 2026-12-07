# Cleanlytics — Intelligent Workbook Analysis & Minimal UX

## Overview

This milestone upgrades Cleanlytics' local workbook ingestion, semantic inference, data quality preparation, multi-sheet relationship discovery, insight generation, and Beginner Mode interface while preserving 100% browser-local execution, zero external requests, existing saved projects, the approved homepage (`/`), and Advanced Mode modules.

## 1. Intelligent Worksheet Structure Detection (`src/lib/data/workbook-structure.ts`)

- **XY-cut 2D Region Segmentation**: Detects horizontal blank-row separations and vertical blank-column gaps to split side-by-side tables (such as a primary table beside a VLOOKUP/lookup exercise block) and vertically stacked tables without hardcoding sheet names, filenames, or columns.
- **Header & Multi-Row Merged Header Detection**: Scans offset headers anywhere in the leading grid rows, skips single-row title banners/notes, detects multi-row/merged parent-child column headers (such as `"Employee Info"` + `"Bonus"` spanning `"Q1"` / `"Q2"`), and resolves clean deduplicated column labels.
- **Footer Summary & Blank Row Handling**: Identifies trailing `Total` / `Subtotal` / `Average` / calculated-sum rows and interior blank spacer rows, excluding them from analytical records while disclosing the exact excluded count (`workbookSummaryNote`) and preserving full source workbooks for download.
- **Role Classification & Ambiguity**: Labels detected blocks (`primary`, `secondary`, `reference`, `exercise`, `summary`, `note`), auto-selects clear primary data tables, keeps helper/exercise/note regions unchecked by default, and flags ambiguous sheets so users can review/adjust before import.
- **Exact Restart Recovery**: Stores detected `workbookImportOptions`, `workbookRange`, `workbookTableName`, `workbookTableRole`, and `workbookSummaryNote` on `Dataset` (`catalog.ts` / `backup.ts`) and passes them consistently in both `inspectWithMeta()` and `ensureTable()` (`engine.ts`) with Excel leading/trailing whitespace preserved (`{ trim: false }`).

## 2. Workbook-First Organization

- **`<WorkbookTabs />` (`src/app/workspace/beginner-ui.tsx`)**: Groups imported sheets and table blocks under their workbook filename using compact Excel-style worksheet/table tabs with record counts and version indicators.
- **Concise Pickers & Views**: Top header switcher (`workspace-shell.tsx`), `Upload Data` (`beginner-upload.tsx`), `My Data` (`beginner-workspace.tsx`), `My Projects` (`projects.tsx`), and `Dashboards` / `Reports` (`beginner-results.tsx`) display concise sheet/table labels rather than repeating the full `.xlsx` filename everywhere.

## 3. Value-Aware Semantic Intelligence (`src/lib/data/beginner-semantics.ts`)

- **`buildSignalsFromSample()` + `understandDataset()`**: Combines header cues across all 30 domains (expanded `HR` cues including `joining date`, `department`, `designation`, `emp id`, `salary`, `payroll`) with sampled column value signals (sequential integer IDs, ID codes, `Person name` patterns, `Salary` / compensation, stringified currency symbols, mixed numeric/text types, ambiguous slash dates, generic `column_N` placeholders).
- **Strict Anti-Hallucination Guards**: Excludes `Identifier`, `Person name`, `Unit price`, `Percentage`, `Text / Details`, and generic `column_*` placeholder columns from sums, means, and frequency charts.

## 4. Plain-Language Quality Review, Multi-Sheet Connections, Insights & Exports

- **Comprehensive Plain-Language Fixes (`beginner-analysis.ts`, `beginner-quality.tsx`)**: Covers exact duplicates, extra spaces, inconsistent capitalization variants (`Title case`), currency-formatted text (`Normalize currency`), numeric text (`Normalize number`), text dates (`Standardize date`), empty columns, missing info, and extreme values—grouping safe fixes separately from judgment calls (`missing`, `outliers`) with plain-language consequences and explicit confirmation before saving reversible cleaned snapshots.
- **Cross-Sheet Stem Matching & Join Safety (`beginner-connections.tsx`, `inspectConnectionSafety`)**: Pairs normalized keys and common key aliases across sheets (for example `Employee ID ↔ Emp_ID`), warns on missing matches or many-to-many duplicate multiplication risks, and links only after explicit confirmation.
- **Role-Grounded Insights & Editable Dashboards (`beginner-analysis.ts`, `beginner-results.tsx`)**: Computes domain-appropriate metrics (`Average Salary`, `Departments`, `Total Revenue USD`, category breakdowns, trends, binned distributions) with definitions and limitations noted clearly, and supports inline dashboard visual customization, filtering, PDF/PNG/CSV export, and multi-sheet `.xlsx` export.

## 5. Verification Coverage & Known Scope Limits

- **Test Browser**: Microsoft Edge (Chromium engine) with all external network requests blocked in offline test harness (`tests/import.mjs`). Standalone Playwright Chromium and Chrome desktop binaries were not present on this Windows environment.
- **Verified Suites After Final Edit**:
  - `npm run lint` (0 errors, 0 warnings)
  - `npm run build` (`next build --webpack`, 27 static/SSG route entries)
  - `npm audit` (0 vulnerabilities after `npm audit fix` updated transitive dev dependency `minimatch` `11.0.9 → 11.0.10`)
  - `npm run test:import -- --intelligent-workbook`
  - `npm run test:import -- --beginner` (plus 1440×960 desktop, 768×1024 tablet, and 390×844 mobile light/dark screenshots visually inspected)
  - `npm run test:import -- --beginner-domains`
  - `npm run test:import -- --workspace-ux`
  - `npm run test:import -- --bi`, `--security`, `--upgrade`, `--module11-core`, `--module12-core`, and default `npm run test:import`
- **Known Limits**: Formulas in multi-sheet `.xlsx` workbooks are not evaluated by `read-excel-file/browser` (only cached/literal cell values are read), and Cleanlytics `.xlsx` exports write clean tabular values, column headers, freeze panes, and autofilters without reproducing original source formulas or cell styling. Standalone non-Edge browsers (`chrome` / `chromium` channels) were not runnable locally due to missing local binaries.

## 6. AI & Tool Disclosure

- Built using existing Cleanlytics infrastructure (Next.js 16 App Router, DuckDB-Wasm, Apache ECharts, TanStack Table, read-excel-file, fflate, idb, Zod) with Playwright Core for browser verification.
