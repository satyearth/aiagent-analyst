"use client";

import { useDatasets } from "@/app/workspace/datasets";
import { DashboardView } from "@/app/workspace/dashboard-view";
import { BeginnerEmpty, BeginnerHeader } from "@/app/workspace/beginner-ui";

export default function DashboardPage() {
  const { active, project } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page">
        <BeginnerHeader
          title="Dashboard"
          description="Automatic key metrics, interactive charts, and plain-language insights."
        />
        <BeginnerEmpty
          title="No spreadsheet loaded yet"
          description="Upload an Excel workbook or CSV file first to generate an interactive dashboard."
        />
      </div>
    );
  }
  return <DashboardView key={`${project?.id ?? ""}:${active.rootOriginalId ?? active.id}`} data={active} />;
}
