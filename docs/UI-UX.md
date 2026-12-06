# Workspace usability redesign

The approved homepage is the visual reference. The workspace retains its Warm Stone and Obsidian themes, text wordmark, local engine, and saved project and dataset identities.

| Milestone | Status |
| --- | --- |
| 1. Design audit and inventory | Inspected the current Overview, SQL Studio, Visualization Studio, route registry, shared controls, and module forms. The main issues were duplicated navigation, prominent secondary actions, and native-looking pickers inside dense panels. |
| 2. Shared system and controls | Retained the homepage tokens. Added workspace-only picker, file input, selection, and responsive touch styles. |
| 3. Selectors and shell | Kept native form and selection events. Added themed top-layer pickers, project and dataset search for longer lists, and duplicate dataset labels in the header. |
| 4. Individual route composition | Added the Overview journey, project name dialogs, import steps, separate destructive controls, results-first Analytics, SQL editor toolbar and disclosures, transformation layout, chart search and actions, a prominent assistant composer, and a report workbench with a live preview and setup inspector. Updated Data Model keyboard movement and field types, Cleaning Studio review language, and the Dashboard Builder entry point. |
| 5. Chart and table presentation | Added whole-number count ticks, shared number labels, a zero-issue profiling state, responsive preview table sizing, and understandable field types. |
| 6. Beginner workflow | Added next-step links with optional cleaning and transformation, plus a saved preference to show or hide guidance. Both modes keep the same tools and saved data. |
| 7. Responsive and keyboard review | Edge captured 372 primary states across the homepage and all 15 workspace routes at 1920, 1440, 1024, 768, 390, and 320px. The workspace ran with and without the bundled retail dataset in both themes. No page-level overflow, unnamed visible buttons or selects, uncaught page exceptions, or external requests were reported. The 78-state final confirmation checked corrected header truncation, updated report and Analytics layouts, and focus restoration at 320px. |
| 8. Production verification | ESLint and the production build passed. The build generated 19 static or statically generated outputs. Across the verification runs, 20 distinct Edge suites and 10 Chromium suites passed. Both browsers passed `npm run test:import -- --workspace-ux` against the final build. |

## Coverage limits

- The styled select picker uses the browser top layer where supported. Other browsers use their platform picker. Project and dataset lists with more than six entries and the chart gallery have explicit search. Other select lists use browser keyboard typeahead, and multi-selects keep their native selection behavior. [MDN customizable select documentation](https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Forms/Customizable_select)
- Route screenshots cover blank and sample-data defaults. Browser tests exercise representative secondary controls, custom chart options, persisted versions, and exports. They do not exhaust every configuration combination or the consent-based WebGPU download.
- Homepage markup and styles were untouched. Twelve baseline comparisons had identical image dimensions and layout. Seven were exact pixel matches, and each of the five others differed by under 0.013% of pixels.
- Impeccable returned no changed-source findings. Its rendered Overview scan retained the advisory for the existing Geist font. The bundled launcher requested an unavailable engine revision, so the run used the installed Impeccable 0.1.35 engine.
