# Module 8 — Professional SQL Studio

Open **SQL Studio** with a dataset selected. Queries, parameter values, results, learning progress and export files remain in the browser. The active dataset is available as `dataset`. Schema Explorer lists other tables in the same project and supplies correctly quoted names.

## Implementation checklist

- [x] P0 — CodeMirror editing, DuckDB-oriented completion and highlighting, query diagnostics, schema metadata, table previews and identifier insertion.
- [x] P0 — Recursively validated read-only SQL, selected/current statement and sequential script execution, cancellation and bounded results.
- [x] P0 — Paginated and virtualized previews, scoped copying and exports, history, saved queries and version metadata.
- [x] P1 — Independent tabs, draft recovery, visual query generation, typed named parameters and local preferences.
- [x] P1 — DuckDB execution plans, chart configuration, compatible dashboard pins and confirmed Parquet snapshots.
- [x] P2 — SQL formatting, learning exercises, function reference, business templates, optimization guidance and query comparison.
- [x] P2 — Application-managed local views, dependency checks and draft, view and learning recovery.
- [x] Verify the production build, offline browser regressions, benchmarks and HTTP startup.

## SQL and resource rules

- SELECT supports filters, aggregates and HAVING, CASE, set operations, subqueries, common table expressions, windows, QUALIFY, GROUPING SETS, ROLLUP, CUBE and allowlisted scalar functions. PIVOT with explicit values and UNPIVOT are covered by the browser suite.
- Recursive SQL supports the bounded increasing integer sequence below, with an upper bound between 1 and 1,000. Other recursive shapes produce an explicit compatibility error.
- JOIN supports INNER, LEFT, RIGHT, FULL, SEMI and ANTI. Keyless joins require small catalog inputs with at most 100,000 input combinations. Check key uniqueness and row grain before aggregating joined results.
- SQL Studio recursively validates DuckDB's syntax tree before binding project relations. Restrictive validation applies to EXPLAIN, view definitions, generated SQL and all statements in a script. Query parameters are passed to DuckDB as typed values. Table functions, external readers, arbitrary catalogs, state changes and extension management are outside the SQL Studio grammar. [DuckDB JSON SQL functions](https://duckdb.org/docs/current/data/json/sql_to_and_from_json)
- Limit each script to 24,000 characters and 12 statements. Queries have a 15-second execution budget, up to 64 result columns and a preview of up to 500 rows within a two-million-character budget. Preview cells above 2,048 characters are shortened and labeled. Literal LIMIT and OFFSET are bounded at 500 and 100,000.
- Full exports are separate from the filtered or selected preview. Full CSV, TSV, Excel, JSON and Parquet exports rerun the validated query. Limits are 100,000 rows, or 20,000 for bound queries, and a 32 MiB estimated output size. CSV and TSV apply spreadsheet formula protection. SQL exports download the query text.
- Local views use one non-parameterized SELECT and expand into CTEs. Derived snapshots use the catalog and can be refreshed from their recorded query, binding values and source dependencies. Dashboard pins use the existing Dashboard Builder query contract.

```sql
WITH RECURSIVE seq(n) AS (
  SELECT 1
  UNION ALL
  SELECT n+1 FROM seq WHERE n<100
)
SELECT * FROM seq ORDER BY n;
```

## Limits and interpretation

- The builder creates SQL from supported controls and keeps manual editor changes separate. Additional joins use the base table's keys. Ambiguous model relationships require manual selection.
- Result charts use the bounded preview. By default they plot returned rows directly. Optional preview aggregation is explicit. Multi-series category charts require unique category/series pairs after any selected aggregation, with up to 20 series.
- Comparisons operate on result previews. Exact unordered matching preserves duplicate counts. Tolerant unordered matching is capped at 200 rows per side. Type-dependent numeric tolerance is available for results with numeric schema metadata. Large integers can lose precision in JavaScript numeric tolerance, so use exact comparisons for those values.
- Explain and Explain Analyze display DuckDB's actual plan and timing. The recommendation text uses query structure and avoids estimated memory or scan statistics. EXPLAIN ANALYZE requires a query without parameters.
- Saved draft SQL and settings recover after reload or browser restart. Result rows remain in memory during the session. Reopen a view or rerun the SQL after a restart for current results.
- The visual builder and business templates use confirmed fields and documented row grain. The template domain suggests a starting pattern and mapping guidance. It does not assign business meaning to fields automatically.

## Verification

Run `npm run test:import -- --module8-studio`, `--module8-workbench`, `--module8-advanced`, `--module8-worker` and `--bench8`. The browser harness blocks all external requests. The restart suite closes and launches a new browser process with the same persistent profile.

Edge and Playwright Chromium passed the core, workbench and advanced suites on the production build with external requests blocked. Additional Edge assertions verified EXPLAIN ANALYZE, exact bound CSV contents, snapshot refresh and project isolation. ESLint and the 18-route production build passed, and npm audit reported zero vulnerabilities. Edge passed all four Phase 1 suites, all six Module 7 suites, the Module 7 persistence follow-up, BI, upgrade, security and delivery. Both browsers recovered from an injected worker startup failure by running a new SQL operation without a page reload. The final production build returned HTTP 200 at localhost:3000.

### Edge benchmark

The query groups a synthetic CSV by region and computes row counts and sales sums. Engine time covers DuckDB description and execution after table loading. UI time covers the run action through the first visible result, including validation and local table loading. These are single observations on this Windows workspace.

| Input rows | Engine time | UI time |
| ---: | ---: | ---: |
| 10,000 | 38.5 ms | 2,505 ms |
| 100,000 | 170.6 ms | 5,639 ms |
| 1,000,000 | 102.6 ms | 10,492 ms |

At 1M rows the test also cancelled a window sort and then verified the exact row count in a new query.

OpenAI Codex implemented the changes and verification with CodeMirror, sql-formatter, DuckDB-Wasm, ECharts and Playwright.
