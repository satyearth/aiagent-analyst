"use client";

import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { WorkbookWorkspace } from "@/features/spreadsheet/spreadsheet-preview";
import { useDatasets } from "@/providers/dataset-provider";

export default function CleanedPage() {
  const { active, project } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page" style={{ padding: "var(--space-5)" }}>
        <PageHeader
          title="Cleaned Workbook"
          description="Compare original and cleaned sheets, edit cells, and download cleaned Excel."
        />
        <EmptyState
          title="No workbook loaded yet"
          description="Upload and clean an Excel workbook first to review the cleaned version."
        />
      </div>
    );
  }
  return <WorkbookWorkspace key={`cleaned:${project?.id ?? ""}:${active.rootOriginalId ?? active.id}`} data={active} mode="cleaned" />;
}
