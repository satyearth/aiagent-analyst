# Cleanlytics UI redesign

The visual direction takes cues from the public [Stacks Inference preview](https://uistacks.dev/templates/llm-ops). Cleanlytics uses its own layouts, icons, controls and styling. The design favors neutral layered surfaces, compact navigation and controls, blue focus and selection, and clearly bounded data tables. The dashboard illustration on the landing page is labeled sample data. Workspace metrics come from the local catalog and analytical engine.

## Coverage checklist

| Surface | Interfaces to cover |
|---|---|
| Global shell | Grouped navigation, compact rail, mobile drawer, breadcrumbs, project and dataset selectors, theme, privacy status, loading, errors and keyboard focus |
| Landing | Navigation, introduction, actions, supported formats, sample chart and metrics, capability list, workflow, privacy and footer |
| Overview | Current project, active dataset, storage, import and guided sample, workflow, quick actions and recent projects |
| Projects | Project list, create, rename, duplicate, delete, dataset list, storage, backup and restore |
| Import Data | Drop zone, files and folders, queue, source history, samples, sheet/range/schema mapping, advanced parsing, paste, blank table, combine, replace and commit |
| Data Preview | Search and filters, ordering, pagination, density, hidden and pinned columns, frozen rows, selection and fullscreen, edits, find/replace, diff and exports |
| Data Profiling | Quality overview, field distributions, keys, duplicate groups, types, sensitive flags, rules, results and recommendations |
| Cleaning Studio | Quality indicators, version history, undo and redo, advanced operations, batch recipes, preview and confirmation |
| Transform Data | Source mappings, step editor, formulas, reshaping, joins and append, diagnostics, preview, lineage, refresh and save |
| Data Model | Relationship canvas, keys and cardinality, filter direction, roles, date tables, measures, validation and result preview |
| Analytics | Overview, filters, descriptive, grouped, time-series and comparison, business templates, model analytics, statistics, forecasts, scenarios, techniques and saved analyses |
| SQL Studio | Tabs, schema explorer, editor, builder, parameters, plans, results, charts, comparisons, learning, saved queries/views, history, export and materialization |
| Data Visualization | Field catalog, mapping, all 24 chart types and variants, source/version, formatting, calculations, filters, overlays, linked previews, library, templates, themes, pinning and export |
| Dashboard Builder | Page tabs, responsive canvas and 13 widget types, selection and formatting, slicers and filters, library, templates, generator, brand kits, bookmarks, story, snapshots, diagnostics and export |
| Smart Assistant | Conversations, assistant preferences, domain prompts, local model and fallback, answer sources, result visuals, proposals and confirmation |
| Reports | Pages and layout, editor blocks, library, templates, auto-report, linked sources, branding, snapshots, recovery and report/data export settings |
| Settings | Appearance, storage, data management, model cache and confirmations |
| Shared visual states | Empty and populated, loading, errors, progress, confirmation, success, active, hover, focus and disabled |
| Shared chart states | Category and value axes, legend, tooltip, labels, conditional formatting, selection, light and dark, and exported appearance |

## Visual verification

- Microsoft Edge rendered all 16 pages at 1366 × 900, 768 × 1024, and 390 × 844 in light and dark mode. The empty workspace and guided retail project used separate browser contexts. The retail project contains two local datasets and exercises persisted dashboard, report and assistant records. Import options were also inspected with `finance-ledger.csv` staged locally.
- The 192-state route pass found no document-level horizontal overflow, unnamed visible buttons, unexpected alerts, uncaught browser errors or requests to external origins. Tables and the relationship canvas retain their own scroll containers. Mobile inspection led to moving the SQL editor and dashboard canvas ahead of their side panels. The follow-up route matrix also passed.
- The nested review captured 80 desktop and mobile views, including import options, preview controls, cleaning review, formula builder, relationship canvas, Analytics tabs, SQL controls and results, visualization formatting and export preview, dashboard drawers, assistant context and model settings, report templates and page setup, and mobile navigation and confirmation. Visualization Studio coverage included all 24 chart types, nine variant fixtures, conditional colors, overlays, export and linked and independent dashboard pins. An additional 35 dark chart captures covered the same chart fixture set. The suite validated six export formats in both themes.
- The public Stacks Inference preview informed the compact navigation and surface contrast. Cleanlytics uses its own data hierarchy, blue state treatments, compact panel corners and dataset controls.

## Functional verification

- `npm run lint` and `npm run build` passed. Next.js generated 19 static or statically generated outputs. The production browser smoke test received HTTP 200 from `localhost:3000` and checked compact dashboard panels, mobile charts, dark SQL syntax and report print colors.
- The 33 Edge suites passed across the production verification runs. The suites covered baseline import, upgrades, Phase 1, BI, delivery and security, plus Modules 7–12. Updated assertions exercise workspace dialogs, including cancellation of a destructive Settings action and the selected dataset after an Assistant cleaning snapshot. Edge blocked external requests during the suites.
- Dashboard and Reports benchmarks ran at 10K, 100K and 1M generated rows. Timings are from this desktop with other browser checks running for part of the benchmark.

| Rows | Dashboard load | Dashboard filter | Report generation | PDF export |
|---:|---:|---:|---:|---:|
| 10,000 | 9,492 ms | 324 ms | 2,994 ms | 478 ms |
| 100,000 | 5,870 ms | 268 ms | 3,884 ms | 379 ms |
| 1,000,000 | 5,101 ms | 95 ms | 17,867 ms | 362 ms |

## Limits

- The route matrix covers empty and populated defaults. Nested workflow checks use representative records and settings. Saved palettes, brand themes, thresholds and other user-specified choices can change the resulting appearance.
- The optional WebLLM model download and inference have separate hardware and network dependencies. This redesign verified the local fallback and the model controls with external requests blocked.
- One parallel chart run logged a transient browser exception. The isolated light and dark chart reruns passed, and the final dark run asserted zero uncaught browser errors after the treemap and overlay fixes.
- Dashboard PDF keeps the existing summary behavior for pages outside the mounted canvas. Wide result grids and the relationship plane scroll within their panels on smaller screens.

## Visual Redesign V2 (Sakani-inspired Design Language)

- Replaced the earlier Stacks-inspired shell tokens with warm stone light (`#fafaf9` / `#ffffff` / `#f5f4f2`) and obsidian dark (`#0f0e0c` / `#141414` / `#1f1f1f`) tokens using `Geist` (`--font-sans`) and `Geist_Mono` (`--font-mono`) typography (`src/app/layout.tsx`, `src/app/globals.css`, `src/app/workspace/workspace.css`).
- Removed the geometric bar logo mark site-wide in favor of a text-only `Cleanlytics` wordmark (`src/components/brand.tsx`) and minimal `"C"` monogram favicon (`src/app/icon.svg`), and replaced UI icons with a consistent `1.6px` stroke outline icon set (`src/components/icon.tsx`, `src/app/workspace/modules.ts`).
- Overhauled the inset workspace shell (`.ws-sheet`), Landing Page & sample DashboardPreview, Overview KPI & DuckDB preview panels, unified segmented/checkbox/range/select/dialog/export controls, shared ECharts palette & geometry (`src/lib/data/chart-theme.ts`, `src/lib/data/chart-option.ts`, `src/lib/data/visualization-option.ts`), and all 16 primary workspace views plus module stylesheets (`visualization.css`, `dashboard.css`, `assistant.css`, `reports.css`).
- Visual QA across desktop (`1440×900` light & dark), tablet (`768×1024`), and mobile (`390×844`) reported `OVERFLOWS: []`; `npm run lint`, `npm run build`, `npm audit` (0 vulnerabilities), and all 32 offline Edge E2E suites passed (`TOTAL_FAILED=0`).

## Homepage alignment (2026-12-06)

Shared tokens live in `src/app/design-tokens.css`. The homepage and workspace share Geist typography, warm neutral surfaces, hairline borders, a 4px spacing scale, restrained corner radii, and monochrome primary actions. The featured homepage preview and native dialogs use the elevation tokens. Workspace chrome uses orange for navigation, selection, and keyboard focus. Green, amber, and red retain their status meanings. `workspace.css` supplies the shared controls, and dense surfaces can use `--control-compact` for 32px controls.

| Coverage | What was visually reviewed |
| --- | --- |
| Homepage, Overview, Projects, Import Data, Settings | Homepage pixel comparison, workspace navigation and dataset selectors, summary ledger, management and backup, upload controls, storage and theme controls |
| Data Preview, Profiling, Cleaning, Transform, Model | Scrollable table, filter inputs, profiling KPIs and charts, quality results, recipe controls, relationship canvas |
| Analytics, SQL Studio, Visualization Studio | Dataset filters and calculated results, query controls and editor, chart canvas and configuration panels |
| Dashboard Builder, Smart Assistant, Reports | Template dashboard, assistant composer and thread controls, report settings and preview |
| Shared states | Module-specific empty and loading states, mobile navigation, destructive confirmation, narrow-screen keyboard focus and theme persistence |

Microsoft Edge captured 186 primary route states from the production build at 1440 × 900, 768 × 1024, and 390 × 844. It rendered the homepage in both themes and all 15 workspace pages both empty and with the bundled 32-row retail dataset. All six homepage screenshots matched the pre-change images pixel for pixel. The final route scan reported zero document-level horizontal overflow, unnamed visible buttons or selectors, uncaught page errors, and requests to external origins. The 320px keyboard check covered Escape and focus restoration, the confirmation dialog's initial focus, and theme persistence after reload.

The visual matrix uses the bundled retail dataset and representative nested workflows. Wide tables and the relationship diagram retain local scrolling. User-configured chart styles, saved themes, and Brand Kits take precedence over defaults. Optional WebGPU inference and exhaustive combinations of saved settings were outside this verification pass.
