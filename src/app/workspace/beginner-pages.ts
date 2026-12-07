import type { ModuleId } from "./modules";

export const beginnerNavPages = [
  { id: "home", label: "Home", icon: "overview" },
  { id: "projects", label: "My Files", icon: "projects" },
  { id: "upload", label: "Upload", icon: "import-data" },
] as const satisfies readonly { id: string; label: string; icon: ModuleId }[];

export const beginnerPages = [
  ...beginnerNavPages,
  { id: "data", label: "Cleaned Data", icon: "data-preview" },
  { id: "fix", label: "Clean", icon: "cleaning-studio" },
  { id: "insights", label: "Dashboard", icon: "dashboard-builder" },
  { id: "dashboards", label: "Dashboard", icon: "dashboard-builder" },
  { id: "reports", label: "Dashboard", icon: "reports" },
  { id: "questions", label: "Dashboard", icon: "smart-assistant" },
] as const satisfies readonly { id: string; label: string; icon: ModuleId }[];

export type BeginnerPage = typeof beginnerPages[number]["id"];

export function beginnerUrl(id: BeginnerPage) {
  switch (id) {
    case "home": return "/upload";
    case "projects": return "/files";
    case "upload": return "/upload";
    case "fix": return "/clean";
    case "data": return "/preview";
    case "insights":
    case "dashboards":
    case "reports":
    case "questions":
      return "/dashboard";
  }
}
