import type { ModuleId } from "./modules";

export const beginnerNavPages = [
  { id: "home", label: "Home", icon: "overview" },
  { id: "projects", label: "My Projects", icon: "projects" },
  { id: "upload", label: "New Analysis", icon: "import-data" },
  { id: "questions", label: "Ask Questions", icon: "smart-assistant" },
] as const satisfies readonly { id: string; label: string; icon: ModuleId }[];

export const beginnerPages = [
  ...beginnerNavPages,
  { id: "data", label: "Cleaned Data", icon: "data-preview" },
  { id: "fix", label: "Review Improvements", icon: "cleaning-studio" },
  { id: "insights", label: "Results", icon: "analytics" },
  { id: "dashboards", label: "Dashboard", icon: "dashboard-builder" },
  { id: "reports", label: "Report", icon: "reports" },
] as const satisfies readonly { id: string; label: string; icon: ModuleId }[];

export type BeginnerPage = typeof beginnerPages[number]["id"];

export function beginnerUrl(id: BeginnerPage) {
  return id === "home" ? "/workspace" : "/workspace/beginner/" + id;
}
