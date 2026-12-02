import { z } from "zod";
import { colorSchema, predicateSchema, visualizationPinSchema } from "./visualization-config";

const safeId = z.string().min(1).max(300);
const safeShort = z.string().max(300);
const safeLong = z.string().max(4000);
export const safeImageDataUrlSchema = z
  .string()
  .max(1_500_000)
  .regex(/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/, "Only PNG, JPEG, WEBP, or GIF local images are permitted.");

export const PositionSchema = z.strictObject({
  x: z.number().int().min(0).max(24),
  y: z.number().int().min(0).max(500),
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(40),
});

export const FilterSchema = z.strictObject({
  field: z.string().max(300),
  value: z.string().max(500),
  mode: z.enum(["equals", "from", "until", "contains", "at least", "at most", "missing"]),
});

export const MappingSchema = z.strictObject({
  dimension: z.string().max(300),
  measure: z.string().max(300),
  second: z.string().max(300),
  aggregation: z.string().max(64),
  kind: z.string().max(64),
  sort: z.string().max(64),
});

export const CustomMeasureSchema = z.strictObject({
  id: safeId,
  name: safeShort,
  expression: z.string().max(512),
});

export const BrandThemeSchema = z.strictObject({
  id: safeId.optional(),
  name: z.string().min(1).max(120),
  palette: z.array(colorSchema).min(2).max(12),
  background: colorSchema.optional(),
  surface: colorSchema.optional(),
  text: colorSchema.optional(),
  font: z.enum(["inherit", "sans-serif", "serif", "monospace"]).optional(),
  radius: z.number().int().min(0).max(24).optional(),
  logoDataUrl: safeImageDataUrlSchema.optional(),
  brandTitle: safeShort.optional(),
});

export const WidgetKindSchema = z.enum([
  "chart",
  "kpi",
  "table",
  "pivot",
  "slicer",
  "text",
  "image",
  "shape",
  "nav",
  "insight",
  "sparkline",
  "progress",
  "scenario",
]);

export const WidgetSchema = z.strictObject({
  id: safeId,
  title: safeShort,
  mapping: MappingSchema,
  color: z.string().max(32),
  labels: z.boolean(),
  legend: z.boolean().optional(),
  customExpr: z.string().max(512).optional(),
  queryId: z.string().max(300),
  drill: z.string().max(300),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  visualization: visualizationPinSchema.optional(),
  widgetType: WidgetKindSchema.optional(),
  variant: z.enum(["default", "grouped", "stack", "percent", "smooth", "step", "diverging", "sparkline"]).optional(),
  zIndex: z.number().int().min(0).max(100).optional(),
  locked: z.boolean().optional(),
  hidden: z.boolean().optional(),
  groupId: safeShort.optional(),
  customWidthPx: z.number().min(120).max(2400).optional(),
  customHeightPx: z.number().min(80).max(2400).optional(),
  mobilePos: PositionSchema.optional(),
  tabletPos: PositionSchema.optional(),
  bgColor: colorSchema.optional(),
  borderColor: colorSchema.optional(),
  textColor: colorSchema.optional(),
  fontFamily: z.enum(["inherit", "sans-serif", "serif", "monospace"]).optional(),
  fontSize: z.number().int().min(10).max(32).optional(),
  dynamicTitle: safeShort.optional(),
  visibilityRule: z.strictObject({
    fieldOrMetric: safeShort,
    op: z.enum([">", "<", "=", "not_empty"]),
    threshold: safeShort,
  }).optional(),
  tooltipConfig: z.strictObject({
    enabled: z.boolean(),
    extraFields: z.array(safeShort).max(8).optional(),
    showChart: z.boolean().optional(),
  }).optional(),
  interactionMode: z.enum(["cross_filter", "highlight", "none"]).optional(),
  targetPageId: safeShort.optional(),
  targetBookmarkId: safeShort.optional(),
  slicerSyncGroup: safeShort.optional(),
  slicerMode: z.enum(["list", "range", "date", "relative"]).optional(),
  pivotColumn: safeShort.optional(),
  comparisonField: safeShort.optional(),
  targetValue: z.number().optional(),
  comparisonMode: z.enum(["target", "second_field", "period"]).optional(),
  textContent: safeLong.optional(),
  annotationNote: safeLong.optional(),
  imageDataUrl: safeImageDataUrlSchema.optional(),
  imageAlt: safeShort.optional(),
  shapeKind: z.enum(["rect", "pill", "callout", "divider"]).optional(),
  shapeText: safeShort.optional(),
  scenarioConfig: z.strictObject({
    paramName: safeShort,
    targetMeasure: safeShort,
    baseMultiplier: z.number(),
    min: z.number(),
    max: z.number(),
    step: z.number().positive(),
    current: z.number(),
    unit: safeShort.optional(),
  }).optional(),
  modelMeasureId: safeShort.optional(),
  modelDimensionId: safeShort.optional(),
  modelDimensionField: safeShort.optional(),
  analysisId: safeShort.optional(),
  filters: z.array(FilterSchema).max(24).optional(),
  nestedFilters: z.array(predicateSchema).max(24).optional(),
});

export const BoardPageSchema = z.strictObject({
  id: safeId,
  name: safeShort,
  hidden: z.boolean().optional(),
  widgets: z.array(WidgetSchema).max(60),
  filters: z.array(FilterSchema).max(24),
  nestedFilters: z.array(predicateSchema).max(24).optional(),
});

export const BookmarkSchema = z.strictObject({
  id: safeId,
  name: safeShort,
  pageId: safeId,
  filters: z.array(FilterSchema).max(24),
  nestedFilters: z.array(predicateSchema).max(24).optional(),
  slicers: z.record(safeShort, z.array(safeShort).max(200)).optional(),
  cross: FilterSchema.optional(),
  highlight: z.strictObject({ field: safeShort, value: safeShort }).optional(),
  scenarioValues: z.record(safeShort, z.number()).optional(),
  createdAt: z.number(),
});

export const StorySlideSchema = z.strictObject({
  id: safeId,
  title: safeShort,
  caption: safeLong,
  annotation: safeLong.optional(),
  pageId: safeId,
  bookmarkId: safeId.optional(),
});

export const SnapshotResultSchema = z.strictObject({
  title: safeShort,
  columns: z.array(safeShort).max(64),
  rows: z.array(z.array(z.string().max(1000).nullable()).max(64)).max(500),
});

export const SnapshotSchema = z.strictObject({
  id: safeId,
  name: safeShort,
  note: safeLong.optional(),
  takenAt: z.number(),
  sourceDatasetId: safeId,
  sourceVersion: safeShort,
  pageId: safeId,
  results: z.record(safeId, SnapshotResultSchema),
});

export const VersionSchema = z.strictObject({
  id: safeId,
  label: safeShort,
  savedAt: z.number(),
  snapshotJson: z.string().max(500_000),
});

export const BoardSchema = z.strictObject({
  id: safeId,
  name: safeShort,
  widgets: z.array(WidgetSchema).max(60),
  filters: z.array(FilterSchema).max(24),
  measures: z.array(CustomMeasureSchema).max(50).optional(),
  pages: z.array(BoardPageSchema).max(25).optional(),
  activePageId: safeShort.optional(),
  nestedFilters: z.array(predicateSchema).max(24).optional(),
  folder: safeShort.optional(),
  tags: z.array(safeShort).max(20).optional(),
  favorite: z.boolean().optional(),
  description: safeLong.optional(),
  updatedAt: z.number().optional(),
  theme: BrandThemeSchema.optional(),
  bookmarks: z.array(BookmarkSchema).max(40).optional(),
  storySlides: z.array(StorySlideSchema).max(40).optional(),
  snapshots: z.array(SnapshotSchema).max(20).optional(),
  versions: z.array(VersionSchema).max(15).optional(),
  sourceDeps: z.array(z.strictObject({ datasetId: safeId, version: safeShort })).max(32).optional(),
  lastRefreshedAt: z.number().optional(),
});

export const PortableDashboardSchema = z.strictObject({
  version: z.literal(1),
  app: z.literal("cleanlytics-dashboard"),
  exportedAt: z.number(),
  dataset: safeShort,
  board: BoardSchema,
  embeddedData: z.strictObject({
    name: safeShort,
    columns: z.array(z.strictObject({ name: safeShort, type: safeShort })).min(1).max(64),
    rows: z.array(z.array(z.string().max(1000).nullable()).max(64)).max(5000),
  }).optional(),
});

export function validatePortableDashboard(raw: unknown) {
  // Also accept legacy `{ dataset, board }` exports produced by older Dashboard Builder versions
  const portable = PortableDashboardSchema.safeParse(raw);
  if (portable.success) return portable;
  const legacy = z.strictObject({
    dataset: safeShort,
    board: BoardSchema,
  }).safeParse(raw);
  if (legacy.success) {
    return {
      success: true as const,
      data: {
        version: 1 as const,
        app: "cleanlytics-dashboard" as const,
        exportedAt: Date.now(),
        dataset: legacy.data.dataset,
        board: legacy.data.board,
      },
    };
  }
  return portable;
}
