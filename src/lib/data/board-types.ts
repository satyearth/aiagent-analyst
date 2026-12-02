import type { Mapping, Filter } from "./analytics";

export interface Position { x: number; y: number; w: number; h: number }
export interface CustomMeasure { id: string; name: string; expression: string }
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
  visualization?:import("./visualization-config").VisualizationPin;
}
export interface Board {
  id: string;
  name: string;
  widgets: Widget[];
  filters: Filter[];
  measures?: CustomMeasure[];
}
export interface Boards { active: string; items: Board[] }
export const noBoards: Boards = { active: "", items: [] };
