"use client";

import { useDatasets } from "@/app/workspace/datasets";
import { SpreadsheetPreview } from "@/app/workspace/spreadsheet-preview";
import { BeginnerEmpty, BeginnerHeader } from "@/app/workspace/beginner-ui";

export default function PreviewPage() {
  const { active, project } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page">
        <BeginnerHeader
          title="Cleaned Data"
          description="Inspect, edit, compare, and download your spreadsheet."
        />
        <BeginnerEmpty
          title="No spreadsheet loaded yet"
          description="Upload an Excel workbook or CSV file first to review your cleaned data."
        />
      </div>
    );
  }
  return <SpreadsheetPreview key={`${project?.id ?? ""}:${active.rootOriginalId ?? active.id}`} data={active} />;
}
