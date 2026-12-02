import dynamic from "next/dynamic";
import { notFound } from "next/navigation";
import { modules } from "../modules";

const lazy = {
  "import-data": dynamic(() => import("../import-data").then(m => m.ImportData)),
  "data-preview": dynamic(() => import("../data-preview").then(m => m.DataPreview)),
  "data-profiling": dynamic(() => import("../data-profiling").then(m => m.DataProfiling)),
  "cleaning-studio": dynamic(() => import("../cleaning-studio").then(m => m.CleaningStudio)),
  "transform-data": dynamic(() => import("../transform-data").then(m => m.TransformData)),
  "data-model": dynamic(() => import("../data-model").then(m => m.DataModelView)),
  "sql-editor": dynamic(() => import("../sql-editor").then(m => m.SqlEditor)),
  analytics: dynamic(() => import("../analytics").then(m => m.Analytics)),
  "data-visualization": dynamic(() => import("../visualization-studio").then(m => m.VisualizationStudio)),
  "dashboard-builder": dynamic(() => import("../dashboard-builder").then(m => m.DashboardBuilder)),
  "smart-assistant": dynamic(() => import("../assistant").then(m => m.Assistant)),
  reports: dynamic(() => import("../reports").then(m => m.Reports)),
  projects: dynamic(() => import("../projects").then(m => m.Projects)),
  settings: dynamic(() => import("../settings").then(m => m.Settings)),
} as const;

export const dynamicParams = false;

export function generateStaticParams() {
  return modules.filter(m => m.id !== "overview").map(m => ({ module: m.id }));
}

export default async function ModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module: id } = await params;
  const current = modules.find(m => m.id === id);
  if (!current || current.id === "overview") notFound();
  const View = lazy[current.id];
  return <View />;
}
