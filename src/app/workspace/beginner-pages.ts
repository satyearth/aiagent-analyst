import type { ModuleId } from "./modules";

export const beginnerPages = [
  { id: "home", label: "Home", icon: "overview" },
  { id: "projects", label: "My Projects", icon: "projects" },
  { id: "upload", label: "Upload Data", icon: "import-data" },
  { id: "data", label: "My Data", icon: "data-preview" },
  { id: "fix", label: "Fix Problems", icon: "cleaning-studio" },
  { id: "insights", label: "Insights", icon: "analytics" },
  { id: "dashboards", label: "Dashboards", icon: "dashboard-builder" },
  { id: "questions", label: "Ask Questions", icon: "smart-assistant" },
  { id: "reports", label: "Reports", icon: "reports" },
] as const satisfies readonly { id: string; label: string; icon: ModuleId }[];

export type BeginnerPage = typeof beginnerPages[number]["id"];

export function beginnerUrl(id: BeginnerPage) {
  return id === "home" ? "/workspace" : "/workspace/beginner/" + id;
}
