import { notFound } from "next/navigation";
import { DashboardBuilder, ModulePlaceholder } from "../views";
import { modules } from "../modules";

export const dynamicParams = false;

export function generateStaticParams() {
  return modules.filter(m => m.id !== "overview").map(m => ({ module: m.id }));
}

export default async function ModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module: id } = await params;
  const current = modules.find(m => m.id === id);
  if (!current) notFound();
  return current.id === "dashboard-builder" ? <DashboardBuilder /> : <ModulePlaceholder module={current} />;
}
