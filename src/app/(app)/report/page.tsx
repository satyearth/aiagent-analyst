"use client";

import { EmptyState, PageHeader } from "@/components/ui/page-header";
import { ReportView } from "@/features/report/report-view";
import { useDatasets } from "@/providers/dataset-provider";

export default function ReportPage() {
  const { active } = useDatasets();
  if (!active) {
    return (
      <div className="bn-page">
        <PageHeader
          title="Executive report"
          description="Review the figures and download a PDF with your dashboard filters."
        />
        <EmptyState
          title="No workbook analyzed yet"
          description="Open an Excel file, then choose what to include on the dashboard."
        />
      </div>
    );
  }
  return <ReportView key={active.id} data={active} />;
}
