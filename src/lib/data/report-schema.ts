import { z } from "zod";
import { BrandThemeSchema, safeImageDataUrlSchema } from "./dashboard-schema";

export const ReportPageSizeSchema = z.enum(["a4", "letter", "custom"]);
export type ReportPageSize = z.infer<typeof ReportPageSizeSchema>;

export const ReportOrientationSchema = z.enum(["portrait", "landscape"]);
export type ReportOrientation = z.infer<typeof ReportOrientationSchema>;

export const ReportMarginsSchema = z.object({
  top: z.number().min(4).max(50).default(15),
  right: z.number().min(4).max(50).default(15),
  bottom: z.number().min(4).max(50).default(18),
  left: z.number().min(4).max(50).default(15),
});
export type ReportMargins = z.infer<typeof ReportMarginsSchema>;

export const ReportResultSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string().nullable())),
});

export const ReportSectionSchema = z.object({
  id: z.string().min(1),
  title: z.string().max(240),
  text: z.string().max(25000),
  kind: z.string().min(1).max(64),
  result: ReportResultSchema.optional(),
  color: z.string().max(40).optional(),
  labels: z.boolean().optional(),
  width: z.enum(["full", "half"]).optional(),
  align: z.enum(["left", "center", "right"]).optional(),
  pageBreakAfter: z.boolean().optional(),
  linked: z.boolean().optional(),
  sourceRef: z.string().max(240).optional(),
  refreshedAt: z.number().optional(),
  imageDataUrl: safeImageDataUrlSchema.optional(),
  groupTag: z.string().max(80).optional(),
  border: z.boolean().optional(),
  assumptions: z.string().max(2000).optional(),
}).passthrough();
export type Section = z.infer<typeof ReportSectionSchema>;

export const ReportPageSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  sections: z.array(ReportSectionSchema).max(60),
});
export type ReportPage = z.infer<typeof ReportPageSchema>;

export const ReportVersionSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(120),
  savedAt: z.number(),
  sectionsCount: z.number().int().nonnegative(),
  snapshotSections: z.array(ReportSectionSchema).max(100),
});
export type ReportVersion = z.infer<typeof ReportVersionSchema>;

export const ReportSchema = z.object({
  id: z.string().min(1),
  title: z.string().max(240),
  description: z.string().max(4000),
  layout: z.enum(["single", "columns"]),
  sections: z.array(ReportSectionSchema).max(120),
  pages: z.array(ReportPageSchema).min(1).max(30).optional(),
  activePageId: z.string().optional(),
  pageSize: ReportPageSizeSchema.optional(),
  customWidthMm: z.number().min(80).max(600).optional(),
  customHeightMm: z.number().min(80).max(900).optional(),
  orientation: ReportOrientationSchema.optional(),
  margins: ReportMarginsSchema.optional(),
  headerText: z.string().max(200).optional(),
  footerText: z.string().max(200).optional(),
  showPageNumbers: z.boolean().optional(),
  favorite: z.boolean().optional(),
  folder: z.string().max(80).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  theme: BrandThemeSchema.optional(),
  spacingMm: z.number().min(2).max(24).optional(),
  reportingPeriod: z.string().max(120).optional(),
  assumptions: z.string().max(3000).optional(),
  freshnessNote: z.string().max(400).optional(),
  sourceDeps: z.array(z.object({ datasetId: z.string().min(1), version: z.string() })).max(32).optional(),
  versions: z.array(ReportVersionSchema).max(20).optional(),
  updatedAt: z.number().optional(),
}).passthrough();
export type Report = z.infer<typeof ReportSchema>;

export const PortableReportSchema = z.strictObject({
  version: z.literal(1),
  app: z.literal("cleanlytics-report"),
  exportedAt: z.number(),
  sourceDatasetName: z.string().max(240).optional(),
  report: ReportSchema,
  embeddedData: z.strictObject({
    columns: z.array(z.strictObject({ name: z.string().min(1), type: z.string().min(1) })).min(1),
    rows: z.array(z.array(z.string().nullable())).max(5000),
    truncated: z.boolean().optional(),
    totalRows: z.number().int().nonnegative().optional(),
  }).optional(),
});
export type PortableReport = z.infer<typeof PortableReportSchema>;

export function validatePortableReport(raw: unknown): PortableReport {
  const parsed = PortableReportSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("Imported report JSON failed strict schema validation: " + parsed.error.issues[0]?.message);
  }
  return parsed.data;
}
