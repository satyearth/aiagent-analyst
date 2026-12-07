"use client";

import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { CleaningView } from "@/features/cleaning/cleaning-view";
import { useDatasets } from "@/providers/dataset-provider";

export default function CleanPage() {
  const { active, project } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page">
        <PageHeader
          title="Clean your file"
          description="Detect and fix formatting, duplicates, and missing values safely in your browser."
        />
        <EmptyState
          title="No spreadsheet loaded yet"
          description="Upload an Excel workbook or CSV file first to scan for issues and clean your columns."
        />
      </div>
    );
  }
  return <CleaningView key={`${project?.id ?? ""}:${active.rootOriginalId ?? active.id}`} data={active} />;
}
