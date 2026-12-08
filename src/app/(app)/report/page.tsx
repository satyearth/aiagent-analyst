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
          title="Your analysis is complete"
          description="Prepare and download a paginated executive PDF report from your cleaned workbook."
        />
        <EmptyState
          title="No workbook analyzed yet"
          description="Upload and clean an Excel workbook first to generate a PDF report."
        />
      </div>
    );
  }
  return <ReportView key={active.id} data={active} />;
}
