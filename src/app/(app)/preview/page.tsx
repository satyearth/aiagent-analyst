"use client";

import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { WorkbookWorkspace } from "@/features/spreadsheet/spreadsheet-preview";
import { useDatasets } from "@/providers/dataset-provider";

export default function PreviewPage() {
  const { active, project } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page" style={{ padding: "var(--space-5)" }}>
        <PageHeader
          title="Original Workbook"
          description="Inspect worksheets, headers, formulas, and raw values directly in an Excel-style grid."
        />
        <EmptyState
          title="No workbook loaded yet"
          description="Upload an Excel (.xlsx) workbook first to inspect your sheets before cleaning."
        />
      </div>
    );
  }
  return <WorkbookWorkspace key={`orig:${project?.id ?? ""}:${active.rootOriginalId ?? active.id}`} data={active} mode="original" />;
}
