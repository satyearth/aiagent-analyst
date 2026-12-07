# Cleanlytics — Beginner Mode Real-World Acceptance Report

This report records independent browser verification of the simplified Beginner Mode and continuous four-screen workflow against `tests/fixtures/Cleanlytics_Real_World_Test.xlsx` and `tests/fixtures/Cleanlytics_Test_Answer_Key.txt` (`Northstar Retail | January–June 2026`).

## 1. Workbook Structure & Primary Table Counts

| Worksheet | Expected Region & Records | Observed Cleanlytics Detection | Notes |
| --- | --- | --- | --- |
| `Sales` | `A4:I245` · `241` rows before cleaning (`240` after duplicate `O0031`), `9` cols (`K4:L6`, `K9:L11` separated) | **Exact match:** `A4:I245` · `241` rows, `9` cols (`240` after approved dedup) | Adjacent `Payment Status` (`K4:L6`) & `Sheet check` (`K9:L11`) separated as unchecked reference blocks |
| `Customers` | `A1:F41` · `40` rows, `6` cols | **Exact match:** `A1:F41` · `40` rows, `6` cols | Missing `Preferred Contact` (`C014`) kept blank unless user explicitly chooses a fill |
| `Products` | `A1:E13` · `12` rows, `5` cols | **Exact match:** `A1:E13` · `12` rows, `5` cols | Catalog unit cost and price retained cleanly |
| `Expenses` | `A4:E40` · `36` rows, `5` cols (`A3:E3` merged headings; `A45:B47` separate) | **Exact match:** `A3:E40` · `36` rows, `5` cols (`A45:B47` excluded) | Merged super-headers resolved without duplicating headers; review notes excluded |
| `Inventory` | `A1:E13` · `12` rows, `5` cols | **Exact match:** `A1:E13` · `12` rows, `5` cols | Zero stock (`P003 = 0`) treated as valid count, not missing |

- **Raw primary rows total:** `341` observed (`341` expected).
- **After approved duplicate removal:** `340` observed (`340` expected).
- **False fuzzy duplicate candidates:** `0` on `Sales`, `Customers`, `Expenses` (previously `239` false candidates caused by `Order ID` / `Order Date` prefix proximity).

## 2. Calculation Verification (Independent Node Check vs. Browser Engine)

Every metric below was checked both via an independent Node script directly reading `Cleanlytics_Real_World_Test.xlsx` and inside headless Microsoft Edge running DuckDB-Wasm after approved cleaning and relationship validation (`Sales.Customer ID → Customers.Customer ID`, `Sales.Product ID → Products.Product ID`, `Inventory.Product ID → Products.Product ID`; `Expenses` kept independent and compared over matching reporting months):

| Metric / Breakdown | Answer Key Expected | Independent Node Calculation | Live Browser Result (Cleanlytics) |
| --- | --- | --- | --- |
| Orders | `240` | `240` | `240` (`702 units sold`) |
| Units sold | `702` | `702` | `702` |
| Net sales (`Qty × Price − Discount`) | `₹799,098` | `799098` | `₹7,99,098` (`en-IN` / `₹799,098` `en-US`) |
| Cost of goods sold | `₹474,495` | `474495` | `₹4,74,495` (shown on Gross profit basis) |
| Gross profit | `₹324,603` | `324603` | `₹3,24,603` (before operating expenses) |
| Operating expenses | `₹408,450` | `408450` | `₹4,08,450` (`2026-01-02 to 2026-06-07`) |
| Operating result | `−₹83,847` | `-83847` | `−₹83,847` (before other income/taxes) |
| Payment status | `Paid: 213`, `Pending: 27` | `213` / `27` | `Paid: 213, Pending: 27` |
| Monthly net sales (`2026-01`..`2026-06`) | `92,896` · `146,671` · `136,339` · `160,075` · `127,480` · `135,637` | Exact match | Verified in Monthly net sales chart table |
| Category net sales | Home & Office `381,536`, Electronics `294,261`, Lifestyle `81,984`, Stationery `41,317` | Exact match | Verified in Net sales by category chart table |
| Channel net sales | Store `278,411`, Wholesale `275,856`, Online `244,831` | Exact match | Verified in Net sales by channel chart table |
| Top product | Office Chair (`₹264,347`) | `Office Chair: 264347` | `Office Chair (₹2,64,347)` |
| Inventory snapshot | `358` units · `1` out-of-stock · `5` strictly `<` reorder | Exact match | `358 total units on hand · 1 out of stock · 5 strictly below reorder level` |
| Unmatched customer (`C999`) | Preserved in sales (`239` matched, `1` unmatched) | Verified (`O0021`, `C999`) | Preserved in sales & shown separately (`Unmatched`) |

## 3. Mandatory User Interaction Count

- **Clean unambiguous workbook (no quality issues or joins required, e.g. `Clean_Team_Budget.xlsx`):** **2 actions** — (1) Select/drop file on Screen 1 (*Upload*, auto-advances to Screen 2), (2) Click **Continue** on Screen 2 (*Understand & Choose Goal* — Screen 3 auto-skipped straight to Screen 4 *Your Results*).
- **Workbook with quality issues & cross-sheet relationships (`Cleanlytics_Real_World_Test.xlsx`):** **3 actions** — (1) Select/drop file on Screen 1, (2) Click **Continue** on Screen 2, (3) Click **Review and apply selected improvements** (or **Continue without changes**) on Screen 3 (*Review Improvements* → Screen 4 *Your Results*).
- **Beginner Sidebar Links:** `5` items total — `Home`, `My Projects`, `New Analysis`, `Ask Questions`, `Settings`.

## 4. Inspected Screenshots Across All Four Stages

Playwright headless Edge captured desktop (`1440×960`) and mobile (`390×844`) views in both Light (`Warm Stone`) and Dark (`Obsidian`) themes with zero horizontal overflow verified programmatically (`scrollWidth <= innerWidth + 1`):
- `screen1-upload` — Prominent dropzone, `Choose file`, `Try sample data`, 5-link sidebar, compact header.
- `screen2-understand` — Detected primary tables (`Sales`, `Customers`, `Products`, `Expenses`, `Inventory`) pre-selected, 4 separate helper/note blocks tucked cleanly under expandable disclosure, 5 plain-language goals, single `Continue` button.
- `screen3-review` — Grouped fixes (exact duplicates, spacing/casing, mixed text dates) + optional blank-cell decision left unchecked + star-schema validated relationships + independent `Expenses` disclosure.
- `screen4-overview`, `screen4-data`, `screen4-dashboard`, `screen4-report` — Immediate KPI ledger, interactive ECharts visuals, clean `YYYY-MM-DD` / unformatted IDs / `—` blank cells with `View original table` & `View cleaned version` toggles, saved Dashboard PDF, PDF report, and 5-sheet cleaned `.xlsx` workbook export.

## 5. Verification Coverage & Remaining Limitations

- **Verified Passed After Latest App Code Changes (Microsoft Edge, external requests blocked):**
  - `npm run lint` (`0` errors, `0` warnings) & `npm run build` (`27` static/SSG outputs)
  - `npm run test:import -- --real-workbook`
  - `npm run test:import -- --beginner`
  - `npm run test:import -- --beginner-domains` (all `31` domain fixtures)
  - `npm run test:import -- --intelligent-workbook` (`Chapter 6` training pattern + merged headers + ambiguous split regions + currency text)
  - `npm run test:import -- --workspace-ux`
  - `npm run test:import -- --security`
- **Remaining Limitations:**
  - Standalone `chromium` and `chrome` binaries are not installed in this Windows test environment, so automated browser execution ran on Microsoft Edge (Chromium engine).
  - Source `.xlsx` formulas are not evaluated by `read-excel-file/browser` (only stored cached/literal cell values are imported), and regenerated cleaned `.xlsx` exports write clean tabular values, column headers, freeze panes, and autofilters without reproducing source Excel formulas or visual cell styling. The unchanged source file remains downloadable in `Cleaned Data`.
