# Module 7 — Data Analytics

Scope is the existing Analytics route, browser-local calculations, and integrations needed to reuse local datasets, models, exports and dashboards.

## Implementation and verification

- [x] P0 — Automatic overview, typed descriptive statistics, grouped exploration, time series, comparisons and grounded insights.
- [x] P1 — Business templates, correlation and inferential statistics, relationship-aware analytics and saved configurations.
- [x] P2 — Forecasting, what-if analysis, and advanced analytical techniques.
- [x] Verify deterministic methods and invalid inputs against known results.
- [x] Verify all ten sample domains, dataset and version switching, local persistence, filtering, dashboard pinning and export.
- [x] Run Module 7, Phase 1 and existing BI regressions in Edge and Chromium with external requests blocked.
- [x] Record 10K, 100K and 1M benchmarks, lint, build and dependency audit.
- [x] Verify the production app on port 3000.
- [x] Verify named advanced-technique settings after reload and a full browser restart.

## Methods and limits

- **Overview and exploration.** DuckDB computes exact counts, distinct counts and quantiles for the filtered data. Numeric summaries exclude non-finite observations. Weighted means require nonnegative weights and positive total weight. Geometric means require positive observations. Grouped views show up to 200 detail rows. Subtotals and percentage contributions use the filtered population before display limits. Pivot shows the first selected measure, with up to 40 column groups. A selected group and its drill path can cross-filter the other analytics sections.
- **Time series.** Week buckets start on Monday, and weekly annual comparisons use 52 weeks. Date or fiscal-boundary periods with incomplete requested coverage leave growth undefined. Calendar gaps appear as missing periods unless additive zero fill is selected. The grid caps results at 1,500 periods. The contribution breakdown shows the largest signed group changes for additive measures when adjacent, complete periods differ by at least 20%. Total-to-date calculations cover the selected date range. Use daily periods for exact month- and quarter-to-date calculations.
- **Comparisons.** Confirm the same units, currencies and aggregation grain. Relative differences divide by the absolute reference. Zero references leave relative differences undefined. Percentage-point differences apply to inputs already expressed on a 0–100 scale. Year-over-year comparisons require equal-length date ranges, including around leap days.
- **Statistical analysis.** Pearson uses paired finite observations. Spearman uses tied average ranks. The worker evaluates t-tests, ANOVA, chi-square, linear and logistic regression, Z-scores, and Jarque–Bera and Anderson–Darling normality tests. Outputs include method-specific assumptions, interval or effect estimates where defined, and explicit diagnostics for constant, sparse, singular or nonconvergent inputs. Small-sample normality probabilities use 399 reproducible simulations. Limits are 12,000 observations, 4,000 for Anderson–Darling, six correlation fields and eight predictors. Sampling is opt-in and labeled.
- **Business templates.** A matching field name can suggest a mapping. Confirm units, entity grain and metric assumptions before the query runs. Each metric shows its definition and missing requirements. Templates provide operational calculations from mapped data. Lifetime revenue uses the stated constant-value and lifetime assumptions.
- **Forecasting.** Four methods share a chronological holdout and the selected model is refit to the history. MAE and RMSE use the holdout. MAPE excludes zero actuals. Approximate 95% prediction intervals apply to eligible linear forecasts with at least 32 observations. Maximum history is 1,200 periods and maximum horizon is 120. Forecasts are estimates.
- **Scenarios.** User inputs are independent assumptions. The allowed expression grammar runs in DuckDB. Goal seek evaluates 129 starting candidates and refines bounded sign changes. It returns verified numerical solutions and reports when it found no verified solution within the bounds. A grid search can miss roots between samples.
- **Advanced techniques.** Cohort membership uses the first activity visible under the applied filters. Funnels require strictly increasing event timestamps. Basket pairs deduplicate items per transaction and cap work at 50 items per basket or one million candidate pairs. K-means uses seeded initialization and a labeled reservoir of up to 2,000 complete observations. Silhouette uses at most 150 observations. Anomaly rules flag outliers for review.
- **Related data.** The planner checks active relationships and live lookup-key uniqueness. It rejects ambiguous paths and many-to-many multiplication. Directional filters use existence checks.
- **Insights.** Rules retain the dataset, version, filters and related evidence. The display includes concentration, unusually large movements, growth changes, relationship signals and comparison deviations. The group-change insight shows signed differences for the largest changes in equivalent periods. The arithmetic identifies where a change occurred. Causal attribution requires additional analysis. Insight history contains the evidence captured at save time.
- **Persistence and sharing.** Save named configurations for grouped views, comparison baselines, descriptive statistics, related-table analyses, business templates and advanced techniques. Advanced-technique presets store mappings, parameters and filters in the dataset's IndexedDB record. New cleaning versions have their own presets. Reopening checks available fields and recalculates on demand. Statistical settings, forecasts and scenarios also support local saves. A replaced source reloads the overview. Results in specialized tabs calculate when run. Dashboard pins apply to compatible overview charts. The current result exports to a local CSV.
## Verification results

Production build generated 18 static outputs. The initial delivery passed ESLint with a ref-cleanup warning in `datasets.tsx`. `npm audit` reported zero vulnerabilities. The local Analytics route returned HTTP 200 at `http://localhost:3000/workspace/analytics`.

The deterministic math run passed 18 cases.

```powershell
node --experimental-strip-types --test tests/module7-stat.test.mjs tests/module7-forecast.test.mjs tests/module7-scenario.test.mjs tests/module7-techniques-clustering.mjs
```

### Edge benchmarks

Production build, local synthetic data, external browser requests blocked. Other verification suites were running on the same machine. Overview timing includes route load and worker setup. Times are in milliseconds.

| Rows | Import inspection | Automatic overview | Grouped analysis | Monthly time series | Parquet export |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 | 8,050 | 6,955 | 259 | 918 | 1,431 |
| 100,000 | 8,727 | 6,446 | 254 | 487 | 933 |
| 1,000,000 | 28,871 | 17,722 | 2,157 | 1,498 | 3,262 |

Run the benchmark with `npm run test:import -- --bench7`.

### Browser regressions

Edge and installed Chromium revision 1248 passed all six Module 7 suites, the four Phase 1 suites, `--bi` and `--upgrade`. Edge also passed `--security` and `--delivery`. The harness blocked external requests and asserted that none were attempted. Tests cover representative metrics in each domain and include dataset version switching, saved configurations, known statistical fixtures, local export and dashboard pinning.

Use `npm start -- -H localhost -p 3000` after building to launch the production app locally.

### Persistence follow-up

Use `npm run test:import -- --module7-technique-persistence` to verify persisted mappings, row limits and filters. The regression saves a named Ranking configuration, reopens it after reload and after closing and relaunching a persistent browser profile, then recomputes a known result. It also verifies that a new cleaned version has its own presets. Edge and Chromium passed with external requests blocked.
