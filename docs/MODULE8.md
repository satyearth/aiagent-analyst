# Module 8 — Professional SQL Studio

The existing SQL Editor route remains the entry point. Query text, parameters, results and analysis metadata stay in the browser.

## Implementation and verification checklist

- [ ] P0 — Professional editor with syntax, completion and diagnostics. Searchable project schema and safe identifier actions.
- [ ] P0 — Validate all statements and nested expressions, then execute bounded local read-only SQL with cancellation.
- [ ] P0 — Results workspace, history, saved queries and distinctly scoped exports.
- [ ] P1 — Independent draft tabs, visual query builder and typed query parameters.
- [ ] P1 — Execution plans, diagnostics, visualization, dashboard pins and confirmed derived data.
- [ ] P2 — Learning exercises, searchable function reference, templates, query comparison and optimization.
- [ ] P2 — Persistent local views, dependencies, stale-result detection and browser-restart recovery.
- [ ] Verify known results, offline isolation, toolchain checks, existing regressions, browsers and 10K/100K/1M benchmarks.
- [ ] Record limitations, push verified commits and verify local production startup.

### P0 checkpoint

CodeMirror provides SQL highlighting, project-table completion, keyboard editing, diagnostics, line numbers, folding, search, replace and history. The schema explorer lists only project datasets and includes quoted identifier insertion, generated queries and existing model metadata. DuckDB's signed local JSON extension parses queries. Studio validates the nested tree, resolves tables against project data, and binds no arbitrary database objects. The results grid paginates the preview, and full exports rerun a validated query with a separate row cap.

The Edge Studio fixture verified JOIN, CTE, ranking, UNION, sequential scripts, validation of nested sources, plans and TSV export. The existing Edge BI suite passed. Layout uses the existing workspace tokens in light and dark modes.

See the remaining checklist for features still in progress. OpenAI Codex implemented this checkpoint using CodeMirror, DuckDB-Wasm and the existing Playwright setup.
