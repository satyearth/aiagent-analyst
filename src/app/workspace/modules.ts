export const modules = [
  { id: "overview", title: "Overview", path: ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"] },
  { id: "projects", title: "Projects", path: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"] },
  { id: "import-data", title: "Import Data", path: ["M12 15V4", "M8 8l4-4 4 4", "M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"] },
  { id: "data-preview", title: "Data Preview", path: ["M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M3 10h18", "M9 10v11"] },
  { id: "data-profiling", title: "Data Profiling", path: ["M4 19h16", "M7 19v-6", "M12 19V7", "M17 19v-9"] },
  { id: "cleaning-studio", title: "Cleaning Studio", path: ["M4 6h16", "M4 12h16", "M4 18h16", "M9 4v4", "M15 10v4", "M11 16v4"] },
  { id: "transform-data", title: "Transform Data", path: ["M4 8h13", "M14 5l3 3-3 3", "M20 16H7", "M10 13l-3 3 3 3"] },
  { id: "data-model", title: "Data Model", path: ["M3 4h6v5H3z", "M15 4h6v5h-6z", "M9 15h6v5H9z", "M9 6.5h6", "M6 9v8.5h3", "M18 9v8.5h-3"] },
  { id: "sql-editor", title: "SQL Studio", path: ["M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z", "M8 9l3 3-3 3", "M13 15h4"] },
  { id: "analytics", title: "Analytics", path: ["M4 19h16", "M5 15l4.5-4.5 3.5 3.5 6-7", "M16 7h3v3"] },
  { id: "data-visualization", title: "Data Visualization", path: ["M12 3a9 9 0 1 0 9 9h-9z", "M15.5 3.7A9 9 0 0 1 20.3 8.5H15.5z"] },
  { id: "dashboard-builder", title: "Dashboard Builder", path: ["M4 4h16v16H4z", "M4 9h16", "M10 9v11"] },
  { id: "smart-assistant", title: "Smart Assistant", path: ["M12 3l2 5.5L19.5 10.5 14 12.5 12 18l-2-5.5-5.5-2 5.5-2z", "M19 3v3", "M17.5 4.5h3"] },
  { id: "reports", title: "Reports", path: ["M6 3h8l4 4v14H6z", "M14 3v4h4", "M9 13h6", "M9 17h4"] },
  { id: "settings", title: "Settings", path: ["M4 7h16", "M4 17h16", "M9 5v4", "M15 15v4"] },
] as const;

export type ModuleId = typeof modules[number]["id"];

export const moduleGroups: { name: string; items: ModuleId[] }[] = [
  { name: "OVERVIEW", items: ["overview", "projects"] },
  { name: "PREPARE DATA", items: ["import-data", "data-preview", "data-profiling", "cleaning-studio", "transform-data", "data-model"] },
  { name: "ANALYZE", items: ["analytics", "sql-editor", "data-visualization"] },
  { name: "PUBLISH & SHARE", items: ["dashboard-builder", "smart-assistant", "reports"] },
  { name: "PREFERENCES", items: ["settings"] },
];

export function moduleUrl(id: ModuleId) {
  return id === "overview" ? "/workspace" : `/workspace/${id}`;
}

const controls: Record<string, string[]> = {
  collapse: ["M4 4h16v16H4z", "M9 4v16", "M15 9l-3 3 3 3"],
  moon: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"],
  sun: ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M12 2v2", "M12 20v2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M2 12h2", "M20 12h2", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"],
  shield: ["M12 3l7.5 3v5.5c0 4.8-3.4 8-7.5 9.5-4.1-1.5-7.5-4.7-7.5-9.5V6z", "M9 12l2 2 4-4"],
  database: ["M12 5c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z", "M4 8v8c0 1.7 3.6 3 8 3s8-1.3 8-3V8", "M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  chevron: ["M9 6l6 6-6 6"],
  search: ["M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0z", "m15 15 5 5"],
  check: ["m5 12 4 4L19 6"],
  close: ["M6 6l12 12", "M18 6L6 18"],
};

export const iconPaths = {
  ...controls,
  ...Object.fromEntries(modules.map(m => [m.id, [...m.path]])),
} as Record<ModuleId | "collapse" | "moon" | "sun" | "shield" | "database" | "menu" | "chevron" | "close" | "search" | "check", string[]>;
