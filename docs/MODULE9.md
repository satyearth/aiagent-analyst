# Module 9 — Professional Data Visualization Studio

The Studio route is `/workspace/data-visualization`. It uses the existing local dataset catalog, DuckDB-Wasm and Apache ECharts. Source data is preserved. Saved charts and drafts store settings rather than raw result arrays.

## Implementation and verification checklist

- [x] P0 — Dedicated navigation, automatic preview, core charts, typed field mapping and exact DuckDB aggregates.
- [x] P0 — Formatting, chart and workspace filters, project library, draft reload and undo/redo.
- [x] P1 — All 24 chart types, applicable variants, drag-and-drop, advanced appearance and themes.
- [x] P1 — Interactive selections, data table, drill-down, cross-filtering, zoom, model measures, saved SQL and Module 7 outputs.
- [x] P2 — Rule ordering, overlays, annotations, business templates, image and data exports.
- [x] P2 — Independent and linked Dashboard Builder pins, project backup/restore and version-aware refresh.
- [x] Verify Edge and Playwright Chromium offline, representative desktop and mobile screenshots, light and dark themes.
- [x] Run lint, production build, audit, existing regression suites and 10K, 100K and 1M-row benchmarks.
- [x] Record measured results and limitations, push verified commits and verify localhost startup.

## Verification summary & measured benchmarks

- **Build & Audit**: `npm run lint` and `npm run build` passed (19 static/SSG outputs); `/workspace/data-visualization` and `/` returned HTTP `200` on `localhost:3000`. Updated `cross-spawn` to `7.1.2` under `eslint@9.39.5` via compatible lockfile update (`npm audit fix`, without `--force`); `npm audit` reported `0` vulnerabilities across all 465 packages.
- **Offline Browser Suites (`external === []` with non-local network requests aborted)**:
  - **Microsoft Edge**: `--module9-core`, `--module9-charts` (including independent and linked Dashboard pins), `--module9-calculations`, `--module9-sources`, `--module9-recovery`, `--phase1-preview`, `--phase1-profiling`, `--phase1-operations`, `--phase1-workflow`, `--module7-core`, `--module7-business`, `--module7-model`, `--module7-statistics`, `--module7-advanced`, `--module7-techniques`, `--module8-studio`, `--module8-workbench`, `--module8-advanced`, `--module8-worker`, `test:import`, `--bi`, `--delivery`, `--security`, and `--upgrade` all passed.
  - **Playwright Chromium (`chromium-1248`)**: `--module9-core`, `--module9-charts`, `--module9-calculations`, `--module9-sources`, and `--module9-recovery` all passed.
  - **Visual inspection**: Verified desktop light and 390px dark mobile screenshots (`scrollWidth <= innerWidth`).
- **Edge `--bench9` measurements (milliseconds)**:

| Rows | Query (ms) | SVG render after rows (ms) | First chart total (ms) | Data-table interaction (ms) |
|---:|---:|---:|---:|---:|
| 10,000 | 1,776 | 3 | 2,506 | 40 |
| 100,000 | 1,959 | 4 | 2,497 | 40 |
| 1,000,000 | 3,652 | 39 | 4,115 | 45 |

- **Known scope & method limits**: Saved SQL and Module 7 analytical result inputs are bounded in-browser (`fromResult` slices prepared rows to 1,000); scatter/bubble charts above the configured point limit deterministically hash-sample rows; time-series line/area downsampling retains even periods plus endpoints; JSON config/theme imports enforce strict Zod schemas (`128 KB` / `8 KB` caps).
