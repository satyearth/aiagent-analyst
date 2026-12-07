"use client";

import { useDatasets } from "@/app/workspace/datasets";
import { BeginnerQuality } from "@/app/workspace/beginner-quality";
import { BeginnerEmpty, BeginnerHeader } from "@/app/workspace/beginner-ui";

export default function CleanPage() {
  const { active, project } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page">
        <BeginnerHeader
          title="Clean your file"
          description="Detect and fix formatting, duplicates, and missing values safely in your browser."
        />
        <BeginnerEmpty
          title="No spreadsheet loaded yet"
          description="Upload an Excel workbook or CSV file first to scan for issues and clean your columns."
        />
      </div>
    );
  }
  return <BeginnerQuality key={`${project?.id ?? ""}:${active.rootOriginalId ?? active.id}`} data={active} />;
}
