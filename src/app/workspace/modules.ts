export const modules = [
  { id: "overview", title: "Overview", path: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" },
  { id: "projects", title: "Projects", path: "M3 7V5h7l2 3h9v12H3z" },
  { id: "import-data", title: "Import Data", path: "M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5" },
  { id: "data-preview", title: "Data Preview", path: "M3 4h18v16H3zM3 9h18M9 9v11m-6-6h18" },
  { id: "data-profiling", title: "Data Profiling", path: "M4 19V9m6 10V5m6 14v-7m4 7H2" },
  { id: "cleaning-studio", title: "Cleaning Studio", path: "M3 6h7m4 0h7M3 12h12m4 0h2M3 18h3m4 0h11M10 3v6m5 0v6m-9 0v6" },
  { id: "transform-data", title: "Transform Data", path: "M4 7h10m0 0-3-3m3 3-3 3M20 17H10m0 0 3-3m-3 3 3 3" },
  { id: "data-model", title: "Data Model", path: "M3 4h7v6H3zM14 4h7v6h-7zM8 14h8v6H8zM10 7h4M6.5 10v4h1.5m9.5-4v4H16" },
  { id: "sql-editor", title: "SQL Studio", path: "M3 6l5 5-5 5m8 1h9" },
  { id: "analytics", title: "Analytics", path: "M3 3v17h18M7 15v-4m5 4V6m5 9V9" },
  { id: "data-visualization", title: "Data Visualization", path: "M3 3v18h18M7 17v-4m5 4V7m5 10v-7" },
  { id: "dashboard-builder", title: "Dashboard Builder", path: "M3 3h18v18H3zM3 9h18m-7 0v12" },
  { id: "smart-assistant", title: "Smart Assistant", path: "m11 4 2.3 6.7L20 13l-6.7 2.3L11 22l-2.3-6.7L2 13l6.7-2.3zM19 2v5m-2.5-2.5h5" },
  { id: "reports", title: "Reports", path: "M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h6" },
  { id: "settings", title: "Settings", path: "m9 3-1 3-3 1 1 3-2 2 2 2-1 3 3 1 1 3h5l1-3 3-1-1-3 2-2-2-2 1-3-3-1-1-3zM14.5 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0" },
] as const;

export type ModuleId = typeof modules[number]["id"];

export const moduleGroups: { name: string; items: ModuleId[] }[] = [
  { name: "Workspace", items: ["overview", "projects"] },
  { name: "Prepare data", items: ["import-data", "data-preview", "data-profiling", "cleaning-studio", "transform-data", "data-model"] },
  { name: "Analyze", items: ["analytics", "sql-editor", "data-visualization"] },
  { name: "Publish & share", items: ["dashboard-builder", "smart-assistant", "reports"] },
  { name: "Preferences", items: ["settings"] },
];

export function moduleUrl(id: ModuleId) {
  return id === "overview" ? "/workspace" : `/workspace/${id}`;
}

const controls = {
  collapse: "M3 4h18v16H3zM9 4v16m7-12-3 4 3 4",
  moon: "M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z",
  sun: "M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2",
  shield: "m12 3 8 3v6c0 4-4 8-8 10-4-2-8-6-8-10V6zM8.5 12l2.5 2.5 4.5-5",
  database: "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0m0 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
  menu: "M3 6h18M3 12h18M3 18h18",
  chevron: "m9 6 6 6-6 6",
  close: "m6 6 12 12M18 6 6 18",
};
export const iconPaths = { ...controls, ...Object.fromEntries(modules.map(m => [m.id, m.path])) } as Record<ModuleId | keyof typeof controls, string>;
