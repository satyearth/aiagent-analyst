"use client";

import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { CleaningView } from "@/features/cleaning/cleaning-view";
import { useDatasets } from "@/providers/dataset-provider";

export default function CleanPage() {
  const { active, project } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page" style={{ padding: "var(--space-5)" }}>
        <PageHeader
          title="Smart Cleaning"
          description="Detect and fix formatting, duplicates, and missing values inside your workbook."
        />
        <EmptyState
          title="No workbook loaded yet"
          description="Upload an Excel (.xlsx) workbook first to scan worksheets for formatting and data-quality issues."
        />
      </div>
    );
  }
  return <CleaningView key={`${project?.id ?? ""}:${active.rootOriginalId ?? active.id}`} data={active} />;
}
