# Cleanlytics — Phase 1 Master Checklist

**Philosophy:** Simple outside, powerful inside. 100% browser-local execution (zero servers, API keys, or telemetry).  
**Scope:** Modules 1–6, Reusable Data Pipelines, Global Dataset Synchronization, Safety/Privacy, and Full Verification.

---

## Global Architecture & Navigation
- [x] `workspace.css` design tokens, light/dark themes, responsive breakpoints (`Desktop`, `Tablet`, `Mobile`)
- [x] Add `data-profiling`, `transform-data`, and `data-model` routes in `src/app/workspace/modules.ts` and `src/app/workspace/[module]/page.tsx` in logical order (`1. Import Data` -> `2. Data Preview` -> `3. Data Profiling` -> `4. Cleaning Studio` -> `5. Transform Data` -> `6. Data Model`)
- [x] Upgrade IndexedDB schema (`catalog.ts` v3 migration preserving v1/v2 records) with `importHistory`, `importTemplates`, `pipelines`, `models`, `qualityRules`, `cachedProfile`, `fingerprint`, `dependsOn`, and `rootOriginalId`
- [x] Shared `DatasetProvider` synchronization: project-isolated state, active dataset & worksheet persistence, automatic profile cache invalidation, and race-condition guards

---

## Milestone 1 — Module 1: Data Import / Get Data
### Sources
- [x] Excel (`.xlsx`), CSV (`.csv`), JSON (`.json`, `.jsonl`, `.ndjson`), Parquet (`.parquet`), TSV (`.tsv`), Delimited Text (`.txt`), XML (`.xml`), PDF Tables (`.pdf`, digitally generated), OpenDocument Spreadsheet (`.ods`), Copy & Paste, Blank Table, Sample Datasets (10 domains, clean & messy)
- [x] Folder import (`webkitdirectory` + graceful fallback message) *(P1)*
- [x] ZIP archive import (`.zip` with zip-bomb & path-traversal protection, inspectable inner files) *(P1)*
- [x] Nested JSON flattening with configurable array handling (`stringify` vs `expand rows`) *(P1)*
- [x] Related multi-table retail sample project (`January_Sales.xlsx`, `February_Sales.xlsx`, `Customers.xlsx`, `Products.csv`) *(P0)*

### Import Functionality & UI
- [x] Minimal 3-step UI (`Select File -> Preview & Configure -> Confirm Import`), collapsed-by-default advanced options, automatic format/delimiter/encoding/header/type detection, multi-worksheet & range selection, column rename/type map, cancellation, append/join entry point
- [x] Local SHA-256 duplicate file fingerprint detection *(P1)*
- [x] Saved import templates (save, apply, delete) & compact Recent Imports section *(P1)*
- [x] Replace source with updated file + schema compatibility validation *(P1)*
- [x] Editable extracted PDF table preview before confirmation *(P1)*
- [x] Dataset naming + metadata persistence & redirect to `/workspace/data-preview` *(P0)*

---

## Milestone 2 — Module 2: Data Preview / Data Explorer
- [x] TanStack Table + DuckDB-Wasm pagination, global search, column search, sorting, column resize/reorder/visibility/pinning, row numbers, density toggle, inline column stats, virtualization >50 rows, ExportControls
- [ ] Dataset & worksheet switching + Add Data button + version selector + Raw vs Cleaned comparison *(P0)*
- [ ] Advanced `AND` / `OR` multi-filter builder + numeric & date range filters *(P0)*
- [ ] Row/column/cell selection + copy selected cells/rows/columns *(P1)*
- [ ] Cell editing, bulk editing & Find/Replace with mandatory preview + confirmation saving new version *(P0)*
- [ ] Conditional formatting + missing/invalid value highlighting + inline column distribution mini charts + row detail drawer + fullscreen mode + reset config + Continue to Data Profiling *(P1/P2)*

---

## Milestone 3 — Module 3: Automatic Data Profiling
- [ ] Dedicated `/workspace/data-profiling` module auto-running read-only DuckDB profiling on active dataset (cached per immutable version) *(P0)*
- [ ] Dataset-level metrics: rows, columns, missing/nulls, empty rows/cols, exact duplicates, fuzzy duplicate candidates (exact vs sampled indicator), invalid values, mixed types, inconsistent formats, whitespace, outliers, distinct counts, primary key candidates, transparent quality score & recommendations *(P0/P1)*
- [ ] Column-level metrics (type-appropriate): valid/invalid/empty %, distinct, top frequencies, min/max, mean/median/mode, stddev/variance, quartiles/IQR, histograms, categorical bars, string lengths, date range & format detection, inconsistent categories, outliers *(P0)*
- [ ] User-defined quality validation rules (required, numeric range, allowed categories, unique key, regex format, cross-column, date consistency) *(P2)*
- [ ] Local PII/sensitive data detection (email, phone, PAN, Aadhaar, card-like patterns) with explicit false-positive limitations *(P2)*
- [ ] Before-and-after quality comparison & read-only consent workflow (review affected records, select/ignore, unselected by default) + Continue to Cleaning Studio *(P0)*

---

## Milestone 4 — Module 4: Cleaning Studio
- [x] Exact/key-column dedup, drop missing, fill custom, trim, normalize spaces, upper/lower/title case, replace, split, merge, IQR cap/remove, convert type, rename/remove column, undo/redo, Parquet version history
- [ ] Missing values: fill with **mean, median, mode, forward-fill (explicit ordering), backward-fill (explicit ordering), conditional replacement** *(P0/P1)*
- [ ] Duplicate handling: **fuzzy duplicate detection** with configurable similarity threshold, deterministic **keep first / keep last / keep selected / remove selected / merge** *(P1/P2)*
- [ ] Text & format cleaning: remove unwanted characters, regex pattern replace, **standardize inconsistent categories**, **currency/numeric/percentage normalization**, **date standardization**, locale-aware parsing, empty column handling *(P0/P1)*
- [ ] Outlier handling: configurable statistical thresholds (IQR multiplier / Z-score), inspect & explain why flagged, keep/cap/replace/remove *(P1)*
- [ ] Privacy cleaning: **data masking, partial masking, sensitive column removal, local pseudonymization** with explicit anonymization limitations *(P2)*
- [ ] Saved cleaning recipes/templates, bulk multi-column cleaning, restore any historical version, mandatory Detect -> Recommend -> Select -> Preview -> Confirm -> Apply -> Reprofile summary (modified/deleted/expected counts + warnings) + Continue to Transformation *(P0/P1)*

---

## Milestone 5 — Module 5: Transform Data & Reusable Pipelines
- [ ] Dedicated `/workspace/transform-data` studio with `Transform`, `Combine`, `Relationships` areas & Add Data Anytime *(P0)*
- [ ] Column/table transforms: add, rename, remove, reorder, duplicate, type cast, calculated, conditional (`IF/ELSE/CASE`), custom expressions, split, merge, extract, text/math, Group By, Pivot, Unpivot, Transpose (with cardinality guard), Generate Index, Binning, Fill down/up *(P0/P1)*
- [ ] Beginner visual + advanced Expression **Formula Builder** with searchable formula library, safe tokenizer/compiler (no `eval`), arithmetic, ratios, `IF/ELSE/CASE`, text, date, null handling, `ROUND`, `ABS`, `RANK`, `DENSE_RANK`, running totals, moving averages, % change/growth, date diff/age/tenure, window partition & ordering *(P0/P1)*
- [ ] **Append / Union** (2+ sources, auto/manual mapping, type check, missing column handling, optional source file/sheet cols, preview & confirm) *(P0)*
- [ ] **Merge / Join** (`INNER`, `LEFT`, `RIGHT`, `FULL`, `LEFT ANTI`, `RIGHT ANTI`, composite keys, key suggestions, VLOOKUP-style lookup, pre-execution matching/unmatched/null/duplicate/multiplication/Cartesian safeguards) *(P0/P1)*
- [ ] Dataset management: duplicate, reference (cycle guard), rename, replace source, refresh derived, dependency lineage *(P1)*
- [ ] **Reusable Data Pipelines** (`src/lib/data/pipeline.ts`): record structured steps, inspect/edit/reorder/remove with dependency checks, name/duplicate/save/export/import recipes, Replace Source compatibility check -> preview -> confirm -> atomic refresh & cache invalidation *(P1)*

---

## Milestone 6 — Module 6: Data Modeling & Integration
- [ ] Dedicated `/workspace/data-model` visual relationship canvas *(P1)*
- [ ] Draggable table cards (persisted positions), PK/FK badges, zoom & pan, auto-arrange, SVG relationship connectors with cardinality (`1:1`, `1:N`, `N:1`, `N:N`), composite keys *(P1/P2)*
- [ ] Relationship management: automatic suggestions (unconfirmed by default), cardinality & key compatibility detection, null/duplicate/orphan checks, active/inactive toggle, filter direction (`Single`/`Both`) *(P1/P2)*
- [ ] Advanced modeling: Fact/Dimension classification, Star/Snowflake support, **Date table generator**, model-level calculated measures, **Validate Model** (ambiguous paths, cycles, many-to-many double-counting checks), validated multi-table query planner *(P2)*
- [ ] Full end-to-end retail project (`January_Sales.xlsx`, `February_Sales.xlsx`, `Customers.xlsx`, `Products.csv`), employee & finance tests, 10K/100K/1M benchmarks, Edge + Chromium verification, and final documentation updates (`AGENTS.md`, `BLUEPRINT.md`, `PROGRESS.md`, `PHASE1.md`, `README.md`) *(P0)*
