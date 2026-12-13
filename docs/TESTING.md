# Cleanlytics Testing Guide

All automated tests run locally with zero external network dependencies. Browser suites actively intercept and abort any cross-origin request (`external === []` invariant).

## Messy workbook oracle

The permanent fixture `tests/fixtures/Cleanlytics_Messy_500.xlsx` matches the Downloads workbook (SHA-256 `91fd147a85d0ffb63df22f48bbae832c08548ea753788bc2fa7bfcab8db7b3b1`). The named text answer key was absent from Downloads. The supplied target figures were checked against an independent local openpyxl calculation. Only the test suite reads `tests/fixtures/messy-500.expected.json`.

To reproduce the calculation, take Sales A4:K503, excluding the unrelated side table. Deduplicate exact eleven-field tuples before normalization. Parse ISO/year-first or named-month dates and integer INR amounts. Check every recorded amount against quantity times unit price less line discount. Index Customers by Customer ID and Products by Product ID. Group by calendar month, category, region including unmatched, product, customer and normalized channel. Sum quantity times matched product unit cost. Aggregate Expenses and the single Inventory snapshot separately. The browser test compares the pivot values, ranked top ten, original bytes, every exported sales line, dashboard and report figures, and downloaded PDF text.

## Seven synthetic workbook cases

The seven numbered .xlsx files and Cleanlytics_7_Answer_Key.txt at repository root are permanent test inputs. The application never reads the key. After a production build run `node tests/run.mjs --seven`. Set TEST_URL to use a running production instance, TEST_CASES to a subset such as 27, BROWSER_EXECUTABLE to a browser binary, and REAL_WORKBOOK_SCREENSHOTS to a local output directory for screenshots and PDFs. Edge is the default.

Each case starts with a separate persistent profile. The test switches to the last worksheet in multi-table workbooks, checks the proposed plan, opens the dashboard, compares metrics and grouped results with the key, filters, reloads, compares the report, resets scope, checks PDF text and regenerated Excel values, checks original bytes, then closes and reopens the profile. Any cross-origin request fails the case. Action counts include choosing the file and downloading the PDF. They exclude test-only worksheet switches, filter checks, reloads, restart and extra downloads.

Independent reconciliation uses raw workbook rows. Count repeated names as records. For retail, deduplicate complete sales tuples, index product costs and customer regions by key, and keep unknown customers. Count employees from the directory and sum base pay plus bonus from pay records. Group expenses separately from income by month and category. For education, exclude missing marks and use each subject’s pass mark. Compare the January copy with the full original before appending three disjoint registers. For stock, calculate units and cost at the latest date and count tickets separately.

## Test Commands

| Command | Scope | Runner |
|---|---|---|
| `npm run test:unit` | Pure logic tests (delimited CSV/encoding parsing, worksheet 2D region detection) | `node --test` (`tests/unit/*.test.mjs`) |
| `npm run test:isolation` | Browser E2E: explicit sample loading, multi-file sequential uploads, corrupt error handling, reloads, and My Files switching | `tests/e2e/dataset-isolation.mjs` |
| `npm run test:workbook` | Browser E2E: `tests/fixtures/Cleanlytics_Real_World_Test.xlsx` vs. `Cleanlytics_Test_Answer_Key.txt`, live filter recalculation, inline edits, exports, Light/Dark screenshots | `tests/e2e/real-workbook.mjs` |
| `node tests/run.mjs --messy` | 500-row Excel cleaning, relationships, exports, overrides and undo | `tests/e2e/real-workbook.mjs` |
| `npm run test:e2e` | Runs E2E suites (`seven`, `isolation`, `workbook`, `messy-500`) sequentially against production build | `tests/run.mjs --e2e` |
| `npm run test:bench` | 10K, 100K, and 1M row upload, cleaning preview, spreadsheet preview, and dashboard timings | `tests/benchmarks/excel-benchmark.mjs` |
| `npm run test:all` | Runs unit, integration (DuckDB cleaning, ZIP backup/security, intelligent workbook), and E2E suites | `tests/run.mjs --all` |

## Expert Excel checks · 2026-12-13

- Run `node tests/run.mjs --sales` for generated Chapter 7 data. Six records sum to 371 including an intentional 1-unit disagreement with quantity times price. The Books filter yields 121 in the dashboard and report. Repeated order IDs yield three orders. The mixed-currency variant withholds the amount. Separate monthly sheets test permitted append and rejection of overlapping IDs.
- Run `npm run test:all` after a production build. Setting REAL_WORKBOOK_SCREENSHOTS to an output directory enables 60 captures at 1440 × 960, 768 × 1024 and 390 × 844, the Chapter 7 dashboard and the downloaded answer-key PDF. The expected 404 exercises removal of /workspace/sql-editor.
- Sales regression also exercises product and store identifiers together. Six sales of 100 with matching costs 10, 20, 30, 40, 10, 40 must yield gross profit 450. Missing approval must suppress that calculation.
- `npm run test:bench` uses 10K and 100K rows. Set BENCH_MILLION=1 for a separate one-million-row run. Browser memory requirements vary with worksheet structure.
- Browser suites block all external requests. The optional, separately consented model check used an isolated headless Edge profile, Settings and the application worker with two synthetic facts and a synthetic Sales/Region schema. It is intentionally outside test:all. The test covered real generation, not the reliability of every suggestion.

### Measured browser performance

On Windows Edge during this milestone, a five-column synthetic, unstyled XLSX produced the following single-run measurements. The figures are elapsed milliseconds, including browser startup work on navigation. They are not general guarantees for styled workbooks.

| Records | Upload to preview | Grid | Cleaning scan | Dashboard |
| ---: | ---: | ---: | ---: | ---: |
| 10,000 | 2,821 | 23 | 1,500 | 2,677 |
| 100,000 | 3,646 | 277 | 5,005 | 3,548 |
| 1,000,000 | 14,207 | 4,520 | 38,216 | 9,193 |

Cold navigation re-materializes Excel data. Plain, large exports can now use the iterative reader before the full XML parser. Unsupported layouts fall back to the full reader. Relationship-only checks skip repeated quality profiling. The earlier 78.5 s measurement used an older pipeline. These runs do not isolate each optimization or reproduce that historical workload exactly.

## Prerequisites

- Build once first (`npm run build`) or let the runner use an existing `.next` production build on an ephemeral loopback Next.js server.
- Headless browser tests auto-detect Microsoft Edge or Google Chrome on Windows/macOS/Linux via `playwright-core`.
