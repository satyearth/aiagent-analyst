import type { Dataset } from "@/lib/storage/catalog";
import type { Result } from "@/lib/analytics/analytics";

export interface BrandTheme {
  id?: string;
  name: string;
  palette: string[];
  background?: string;
  surface?: string;
  text?: string;
  font?: "inherit" | "sans-serif" | "serif" | "monospace";
  radius?: number;
  logoDataUrl?: string;
  brandTitle?: string;
}

export interface Section {
  id: string;
  title: string;
  text: string;
  kind: string;
  result?: Result;
  color?: string;
  labels?: boolean;
  width?: "full" | "half";
  align?: "left" | "center" | "right";
  pageBreakAfter?: boolean;
  linked?: boolean;
  sourceRef?: string;
  refreshedAt?: number;
  imageDataUrl?: string;
  groupTag?: string;
  border?: boolean;
  assumptions?: string;
  [key: string]: unknown;
}

export interface ReportPage {
  id: string;
  name: string;
  sections: Section[];
}

export interface ReportVersion {
  id: string;
  label: string;
  savedAt: number;
  sectionsCount: number;
  snapshotSections: Section[];
}

export interface Report {
  id: string;
  title: string;
  description: string;
  layout: "single" | "columns";
  sections: Section[];
  pages?: ReportPage[];
  activePageId?: string;
  pageSize?: "a4" | "letter" | "custom";
  customWidthMm?: number;
  customHeightMm?: number;
  orientation?: "portrait" | "landscape";
  margins?: { top: number; right: number; bottom: number; left: number };
  headerText?: string;
  footerText?: string;
  showPageNumbers?: boolean;
  favorite?: boolean;
  folder?: string;
  tags?: string[];
  theme?: BrandTheme;
  spacingMm?: number;
  reportingPeriod?: string;
  assumptions?: string;
  freshnessNote?: string;
  sourceDeps?: { datasetId: string; version: string }[];
  versions?: ReportVersion[];
  updatedAt?: number;
  [key: string]: unknown;
}

export function freshReport(data: Dataset): Report {
  const page1Id = crypto.randomUUID();
  return {
    id: crypto.randomUUID(),
    title: `${data.name} report`,
    description: "",
    layout: "single",
    sections: [],
    pages: [{ id: page1Id, name: "Page 1", sections: [] }],
    activePageId: page1Id,
    pageSize: "a4",
    orientation: "portrait",
    margins: { top: 15, right: 15, bottom: 18, left: 15 },
    showPageNumbers: true,
    reportingPeriod: new Date().toISOString().slice(0, 7),
    freshnessNote: `Source: ${data.name} (${data.rowCount.toLocaleString()} rows · ${data.step?.label ?? "Original"})`,
    sourceDeps: [{ datasetId: data.id, version: data.storageKey ?? data.id }],
    updatedAt: Date.now(),
  };
}

export function getReportPages(report: Report): ReportPage[] {
  if (report.pages?.length) return report.pages;
  return [{ id: report.activePageId || "page-1", name: "Page 1", sections: report.sections }];
}

export function activeReportPage(report: Report): ReportPage {
  const pages = getReportPages(report);
  return pages.find(p => p.id === report.activePageId) ?? pages[0];
}

export function syncTopSections(report: Report, pages: ReportPage[], activePageId?: string): Report {
  const chosenId = activePageId ?? (pages.some(p => p.id === report.activePageId) ? report.activePageId : pages[0]?.id);
  return {
    ...report,
    pages,
    activePageId: chosenId,
    sections: pages.flatMap(p => p.sections),
    updatedAt: Date.now(),
  };
}

export function withActiveReportPage(report: Report, updater: (page: ReportPage) => ReportPage): Report {
  const pages = getReportPages(report);
  const active = activeReportPage(report);
  const nextPages = pages.map(p => (p.id === active.id ? updater(p) : p));
  return syncTopSections(report, nextPages, active.id);
}

export function resolveReportTokens(text: string, data: Dataset): string {
  return text
    .replaceAll("{dataset}", data.name)
    .replaceAll("{rows}", data.rowCount.toLocaleString())
    .replaceAll("{date}", new Date().toISOString().slice(0, 10))
    .replaceAll("{version}", data.step?.label ?? "Original");
}
