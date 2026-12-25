# Analyst Testing Guide

After the production build, run `node tests/run.mjs --analyst --provider --transform --chat-isolation` for focused workspace and vault checks. Set ANALYST_PREVIEW to a local directory to capture previews. The provider test intercepts OpenAI requests with synthetic responses. Other unexpected external requests fail the suite. The tests require no paid services. See [provider coverage](PROVIDERS.md).

## Messy workbook oracle

The test suite reads `tests/fixtures/messy-500.expected.json`.

To reproduce the calculation, take Sales A4:K503, excluding the unrelated side table. Deduplicate exact eleven-field tuples before normalization. Parse ISO/year-first or named-month dates and integer INR amounts. Check every recorded amount against quantity times unit price less line discount. Index Customers by Customer ID and Products by Product ID. Group by calendar month, category, region including unmatched, product, customer and normalized channel. Sum quantity times matched product unit cost. Aggregate Expenses and the single Inventory snapshot separately. The browser test compares the pivot values, ranked top ten, original bytes, every exported sales line, dashboard and report figures, and downloaded PDF text.

## Seven synthetic workbook cases

The seven numbered .xlsx files and AnalysisLab_7_Answer_Key.txt under `tests/fixtures/` are permanent test inputs. The application never reads the key. After a production build run `node tests/run.mjs --seven`. Set TEST_URL to use a running production instance, TEST_CASES to a subset such as 27, BROWSER_EXECUTABLE to a browser binary, and REAL_WORKBOOK_SCREENSHOTS to a local output directory for screenshots and PDFs. Edge is the default.

Each case starts with a separate persistent profile. The test switches to the last worksheet in multi-table workbooks, checks the proposed plan, opens the dashboard, compares metrics and grouped results with the key, filters, reloads, compares the report, resets scope, checks PDF text and regenerated Excel values, checks original bytes, then closes and reopens the profile. Any cross-origin request fails the case. Action counts include choosing the file and downloading the PDF. They exclude test-only worksheet switches, filter checks, reloads, restart and extra downloads.

Independent reconciliation uses raw workbook rows. Count repeated names as records. For retail, deduplicate complete sales tuples, index product costs and customer regions by key, and keep unknown customers. Count employees from the directory and sum base pay plus bonus from pay records. Group expenses separately from income by month and category. For education, exclude missing marks and use each subject’s pass mark. Compare the January copy with the full original before appending three disjoint registers. For stock, calculate units and cost at the latest date and count tickets separately.

## Workspace alignment

After a production build, run `node tests/run.mjs --layout` to check the workspace redirect, empty file rejection, a long workbook name and client navigation at 1920, 1440, 1280, 1024, 768 and 390 CSS pixels. The test compares the wordmark and three header controls, workflow positions and grid top across transitions, then exercises My Files search, sorting, keyboard navigation, rename persistence and canceling deletion. It uses an isolated browser context. Set `TEST_URL` to use a running local production server.

## Test Commands

| Command | Scope | Runner |
|---|---|---|
| `npm run test:connection` | Local API bridge with a mocked NVIDIA NIM and the real OS credential store: missing key, save, server restart, error types, deletion, and log check. Uses a temporary credential name. Requires a build and free port `3000`. Not included in `test:all`. | `tests/integration/connection.mjs` |
| `npm run test:unit` | Pure logic tests: parsing, worksheet detection, semantic/table classification, findings, inference, forecasts, provider contracts/retries/SSE, `compileSelect` SQL security, `resultCsv` formula neutralization, XLSX OPC structure, and backup manifest guards | `node --test` (`tests/unit/*.test.mjs`) |
| `npm run test:isolation` | Browser E2E: workbook isolation, multi-file sequential uploads, corrupt error handling, reloads, and My Files switching | `tests/e2e/dataset-isolation.mjs` |
| `npm run test:workbook` | Browser E2E: `tests/fixtures/AnalysisLab_Real_World_Test.xlsx` vs. `AnalysisLab_Test_Answer_Key.txt`, live filter recalculation, inline edits, exports, Light/Dark screenshots | `tests/e2e/real-workbook.mjs` |
| `node tests/run.mjs --messy` | 500-row Excel cleaning, relationships, exports, overrides, and undo | `tests/e2e/real-workbook.mjs` |
| `npm run test:e2e` | Runs E2E suites (`unchanged-retail`, `seven`, `isolation`, `workbook`, `messy-500`) sequentially against production build | `tests/run.mjs --e2e` |
| `npm run test:bench` | 10K and 100K rows by default (`BENCH_MILLION=1` for 1M). Measures upload, cleaning preview, grid render, and dashboard timings. Not included in `test:all`. | `tests/benchmarks/excel-benchmark.mjs` |
| `node tests/run.mjs --edges` | Browser E2E: study edge cases vs scipy references — missing values, constant columns, invalid inputs, insufficient observations | `tests/e2e/study-edges.mjs` |
| `npm run test:all` | Runs `test:unit` plus all 15 browser suites (`provider`, `edges`, `chat-isolation`, `transform`, `analyst`, `refinement`, `layout`, `unchanged-retail`, `seven`, `isolation`, `workbook`, `messy-500`, `sales`, `security-and-backup`, `intelligent-workbook`) | `tests/run.mjs --all` |

## Responsive coverage

`tests/e2e/workspace-layout.mjs` and `tests/e2e/chat-isolation.mjs` verify all 7 target widths: `320`, `390`, `768`, `1024`, `1280`, `1440`, and `1920` CSS pixels (with `320×568` covered in `workspace-layout.mjs`).

## Targeted checks

Run `node tests/run.mjs --refinement` for empty, ambiguous, and large files, selective fixes, and filtered reports. Run `node tests/run.mjs --integration` for calculations, security, backup, and multi-sheet checks. For route timings run `node tests/benchmarks/routes.mjs 3131` against a production instance listening on that port.

## Continuous integration

`.github/workflows/ci.yml` runs install, TypeScript, ESLint, production build, unit tests, `test:connection`, and browser checks (`--provider --layout --isolation`) on Linux, and install, `scripts/local.mjs` syntax check, TypeScript, ESLint, build, unit tests, `scripts/keyring-smoke.mjs`, `test:connection`, and browser checks (`--provider --layout`) on Windows.
