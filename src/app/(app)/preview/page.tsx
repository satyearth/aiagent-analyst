"use client";

import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { SpreadsheetPreview } from "@/features/spreadsheet/spreadsheet-preview";
import { useDatasets } from "@/providers/dataset-provider";

export default function PreviewPage() {
  const { active, project } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page">
        <PageHeader
          title="Cleaned Data"
          description="Inspect, edit, compare, and download your spreadsheet."
        />
        <EmptyState
          title="No spreadsheet loaded yet"
          description="Upload an Excel workbook or CSV file first to review your cleaned data."
        />
      </div>
    );
  }
  return <SpreadsheetPreview key={`${project?.id ?? ""}:${active.rootOriginalId ?? active.id}`} data={active} />;
}
