import type { Mapping, Filter } from "./analytics";
import type { VisualizationPin, VizFilter } from "./visualization-config";

export interface Position { x: number; y: number; w: number; h: number }
export interface CustomMeasure { id: string; name: string; expression: string }

export type WidgetKind =
  | "chart"
  | "kpi"
  | "table"
  | "pivot"
  | "slicer"
  | "text"
  | "image"
  | "shape"
  | "nav"
  | "insight"
  | "sparkline"
  | "progress"
  | "scenario";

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

export interface VisibilityRule {
  fieldOrMetric: string;
  op: ">" | "<" | "=" | "not_empty";
  threshold: string;
}

export interface ScenarioConfig {
  paramName: string;
  targetMeasure: string;
  baseMultiplier: number;
  min: number;
  max: number;
  step: number;
  current: number;
  unit?: string;
}

export interface Widget extends Position {
  id: string;
  title: string;
  mapping: Mapping;
  color: string;
  labels: boolean;
  legend?: boolean;
  customExpr?: string;
  queryId: string;
  drill: string;
  visualization?: VisualizationPin;

  // Module 10 Designer & Specialized Widget Properties
  widgetType?: WidgetKind;
  variant?: "default" | "grouped" | "stack" | "percent" | "smooth" | "step" | "diverging" | "sparkline";
  zIndex?: number;
  locked?: boolean;
  hidden?: boolean;
  groupId?: string;
  customWidthPx?: number;
  customHeightPx?: number;
  mobilePos?: Position;
  tabletPos?: Position;

  // Styling & Dynamic Title / Conditional Visibility
  bgColor?: string;
  borderColor?: string;
  textColor?: string;
  fontFamily?: "inherit" | "sans-serif" | "serif" | "monospace";
  fontSize?: number;
  dynamicTitle?: string;
  visibilityRule?: VisibilityRule;
  tooltipConfig?: { enabled: boolean; extraFields?: string[]; showChart?: boolean };

  // Interactions, Slicers & Navigation
  interactionMode?: "cross_filter" | "highlight" | "none";
  targetPageId?: string;
  targetBookmarkId?: string;
  slicerSyncGroup?: string;
  slicerMode?: "list" | "range" | "date" | "relative";

  // Specialized Data Configs
  pivotColumn?: string;
  comparisonField?: string;
  targetValue?: number;
  comparisonMode?: "target" | "second_field" | "period";
  textContent?: string;
  annotationNote?: string;
  imageDataUrl?: string;
  imageAlt?: string;
  shapeKind?: "rect" | "pill" | "callout" | "divider";
  shapeText?: string;
  scenarioConfig?: ScenarioConfig;
  modelMeasureId?: string;
  modelDimensionId?: string;
  modelDimensionField?: string;
  analysisId?: string;
  filters?: Filter[];
  nestedFilters?: VizFilter[];
}

export interface BoardPage {
  id: string;
  name: string;
  hidden?: boolean;
  widgets: Widget[];
  filters: Filter[];
  nestedFilters?: VizFilter[];
}

export interface DashboardBookmark {
  id: string;
  name: string;
  pageId: string;
  filters: Filter[];
  nestedFilters?: VizFilter[];
  slicers?: Record<string, string[]>;
  cross?: Filter;
  highlight?: { field: string; value: string };
  scenarioValues?: Record<string, number>;
  createdAt: number;
}

export interface StorySlide {
  id: string;
  title: string;
  caption: string;
  annotation?: string;
  pageId: string;
  bookmarkId?: string;
}

export interface SnapshotResult {
  title: string;
  columns: string[];
  rows: (string | null)[][];
}

export interface DashboardSnapshot {
  id: string;
  name: string;
  note?: string;
  takenAt: number;
  sourceDatasetId: string;
  sourceVersion: string;
  pageId: string;
  results: Record<string, SnapshotResult>;
}

export interface DashboardVersion {
  id: string;
  label: string;
  savedAt: number;
  snapshotJson: string;
}

export interface Board {
  id: string;
  name: string;
  widgets: Widget[];
  filters: Filter[];
  measures?: CustomMeasure[];

  // Module 10 Multi-Page, Library, Brand, Bookmarks, Story, Snapshots, History & Freshness
  pages?: BoardPage[];
  activePageId?: string;
  nestedFilters?: VizFilter[];
  folder?: string;
  tags?: string[];
  favorite?: boolean;
  description?: string;
  updatedAt?: number;
  theme?: BrandTheme;
  bookmarks?: DashboardBookmark[];
  storySlides?: StorySlide[];
  snapshots?: DashboardSnapshot[];
  versions?: DashboardVersion[];
  sourceDeps?: { datasetId: string; version: string }[];
  lastRefreshedAt?: number;
}

export interface Boards {
  active: string;
  items: Board[];
  brandKits?: BrandTheme[];
  draft?: Board;
}

export const noBoards: Boards = { active: "", items: [] };
