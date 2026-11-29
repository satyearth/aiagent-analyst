import { notFound } from "next/navigation";
import { DashboardBuilder } from "../dashboard-builder";
import { ModulePlaceholder } from "../views";
import { modules } from "../modules";

import { ImportData } from "../import-data";
import { CleaningStudio } from "../cleaning-studio";
import { SqlEditor } from "../sql-editor";
import { Analytics } from "../analytics";
import { Assistant } from "../assistant";
import { Reports } from "../reports";
import { Projects } from "../projects";
import { DataPreview } from "../data-preview";

export const dynamicParams = false;

export function generateStaticParams() {
  return modules.filter(m => m.id !== "overview").map(m => ({ module: m.id }));
}

export default async function ModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module: id } = await params;
  const current = modules.find(m => m.id === id);
  if (!current) notFound();
  if (current.id === "cleaning-studio") return <CleaningStudio />;
  if (current.id === "sql-editor") return <SqlEditor />;
  if (current.id === "analytics") return <Analytics />;
  if (current.id === "smart-assistant") return <Assistant />;
  if (current.id === "reports") return <Reports />;
  if (current.id === "projects") return <Projects />;
  if (current.id === "import-data") return <ImportData />;
  if (current.id === "data-preview") return <DataPreview />;
  return current.id === "dashboard-builder" ? <DashboardBuilder /> : <ModulePlaceholder module={current} />;
}
