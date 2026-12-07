# Cleanlytics Testing Guide

All automated tests run locally with zero external network dependencies. Browser suites actively intercept and abort any cross-origin request (`external === []` invariant).

## Test Commands

| Command | Scope | Runner |
|---|---|---|
| `npm run test:unit` | Pure logic tests (delimited CSV/encoding parsing, worksheet 2D region detection) | `node --test` (`tests/unit/*.test.mjs`) |
| `npm run test:isolation` | Browser E2E: explicit sample loading, multi-file sequential uploads, corrupt error handling, reloads, and My Files switching | `tests/e2e/dataset-isolation.mjs` |
| `npm run test:workbook` | Browser E2E: `tests/fixtures/Cleanlytics_Real_World_Test.xlsx` vs. `Cleanlytics_Test_Answer_Key.txt`, live filter recalculation, inline edits, exports, Light/Dark screenshots | `tests/e2e/real-workbook.mjs` |
| `npm run test:e2e` | Runs both E2E suites (`isolation` + `workbook`) sequentially against production build | `tests/run.mjs --e2e` |
| `npm run test:bench` | 10K, 100K, and 1M row upload, cleaning preview, spreadsheet preview, and dashboard timings | `tests/benchmarks/excel-benchmark.mjs` |
| `npm run test:all` | Runs unit, integration (DuckDB cleaning, ZIP backup/security, intelligent workbook), and E2E suites | `tests/run.mjs --all` |

## Prerequisites

- Build once first (`npm run build`) or let the runner use an existing `.next` production build on an ephemeral loopback Next.js server.
- Headless browser tests auto-detect Microsoft Edge or Google Chrome on Windows/macOS/Linux via `playwright-core`.
