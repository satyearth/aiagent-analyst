"use client";

import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { DashboardView } from "@/features/dashboard/dashboard-view";
import { useDatasets } from "@/providers/dataset-provider";

export default function DashboardPage() {
  const { active, project } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page">
        <PageHeader
          title="Dashboard"
          description="Automatic key metrics, interactive charts, and plain-language insights."
        />
        <EmptyState
          title="No spreadsheet loaded yet"
          description="Upload an Excel workbook or CSV file first to generate an interactive dashboard."
        />
      </div>
    );
  }
  return <DashboardView key={`${project?.id ?? ""}:${active.rootOriginalId ?? active.id}`} data={active} />;
}
