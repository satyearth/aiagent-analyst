"use client";

import { useDatasets } from "@/app/workspace/datasets";
import { BeginnerResultsWorkspace } from "@/app/workspace/beginner-results";
import { BeginnerEmpty, BeginnerHeader } from "@/app/workspace/beginner-ui";

export default function DashboardPage() {
  const { active } = useDatasets();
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
  return <BeginnerResultsWorkspace key={`dashboard:${active.id}`} data={active} initialTab="dashboard" />;
}
