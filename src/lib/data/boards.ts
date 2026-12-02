import type { Dataset, SavedQuery } from "./catalog";
import { aggregate, numeric, query, recommend, temporal, where, type Filter } from "./analytics";
import { table } from "./engine";
import { compileSelect } from "./select";
import type { Board, BoardPage, Widget } from "./board-types";

export function getBoardPages(board: Board): BoardPage[] {
  if (!board.pages?.length) {
    return [{
      id: board.activePageId || `${board.id}-page-1`,
      name: "Page 1",
      widgets: board.widgets,
      filters: board.filters,
      nestedFilters: board.nestedFilters,
    }];
  }
  const pageWidgetIds = new Set(board.pages.flatMap(p => p.widgets.map(w => w.id)));
  const externalPins = board.widgets.filter(w => !pageWidgetIds.has(w.id));
  if (!externalPins.length) return board.pages;
  const activeId = board.activePageId && board.pages.some(p => p.id === board.activePageId)
    ? board.activePageId
    : board.pages[0].id;
  return board.pages.map(p => p.id === activeId ? { ...p, widgets: [...p.widgets, ...externalPins] } : p);
}

export function activeBoardPage(board: Board): BoardPage {
  const pages = getBoardPages(board);
  return pages.find(p => p.id === board.activePageId) ?? pages[0];
}

export function withActivePage(board: Board, updater: (page: BoardPage) => BoardPage): Board {
  const pages = getBoardPages(board);
  const active = pages.find(p => p.id === board.activePageId) ?? pages[0];
  const nextPage = updater(active);
  const nextPages = pages.map(p => p.id === active.id ? nextPage : p);
  return {
    ...board,
    activePageId: nextPage.id,
    pages: nextPages,
    widgets: nextPage.widgets,
    filters: nextPage.filters,
    nestedFilters: nextPage.nestedFilters,
    updatedAt: Date.now(),
  };
}

export function selectBoardPage(board: Board, pageId: string): Board {
  const pages = getBoardPages(board);
  const target = pages.find(p => p.id === pageId) ?? pages[0];
  return {
    ...board,
    activePageId: target.id,
    pages,
    widgets: target.widgets,
    filters: target.filters,
    nestedFilters: target.nestedFilters,
  };
}

export function newWidget(data: Dataset, position: number): Widget {
  return {
    id: crypto.randomUUID(),
    title: "",
    mapping: recommend(data),
    color: "#625acb",
    labels: false,
    legend: false,
    customExpr: "",
    queryId: "",
    drill: "",
    x: 0,
    y: position,
    w: 6,
    h: 4,
  };
}

export function retailBoard(data: Dataset, products: boolean): Board {
  const specs = products
    ? [["bar", "Product sales", "Product", "Revenue"], ["donut", "Units by region", "Region", "Units"], ["table", "Orders", "Date", "Revenue"]]
    : [["kpi", "Total revenue", "Region", "Revenue"], ["bar", "Revenue by region", "Region", "Revenue"], ["line", "Daily revenue", "Date", "Revenue"]];
  return {
    id: crypto.randomUUID(),
    name: products ? "Product mix" : "Retail overview",
    filters: [],
    widgets: specs.map(([kind, title, dimension, measure], i) => {
      const w = newWidget(data, i === 2 ? 4 : 0);
      return {
        ...w,
        title,
        x: i === 1 ? 6 : 0,
        w: i === 2 ? 12 : 6,
        drill: dimension === "Region" ? "Product" : "",
        mapping: { ...w.mapping, kind, dimension, measure, sort: kind === "line" ? "dimension" : "descending" },
      };
    }),
  };
}

export function templateBoard(data: Dataset, template: "executive" | "distribution" | "correlation"): Board {
  const rec = recommend(data);
  const nums = data.columns.filter(c => numeric(c.type));
  const cats = data.columns.filter(c => c.type === "VARCHAR");
  const dates = data.columns.filter(c => temporal(c.type));
  const m1 = nums[0]?.name ?? rec.measure;
  const m2 = nums[1]?.name ?? m1;
  const c1 = cats[0]?.name ?? rec.dimension;
  const d1 = dates[0]?.name ?? c1;

  if (template === "distribution") {
    const specs: [string, string, string, string, number, number, number, number][] = [
      ["histogram", `${m1} distribution`, c1, m1, 0, 0, 6, 4],
      ["box", `${m1} spread by ${c1}`, c1, m1, 6, 0, 6, 4],
      ["treemap", `${m1} share by ${c1}`, c1, m1, 0, 4, 12, 4],
    ];
    return {
      id: crypto.randomUUID(),
      name: "Distribution & Spread",
      filters: [],
      widgets: specs.map(([kind, title, dimension, measure, x, y, w, h]) => ({
        ...newWidget(data, y),
        title, x, y, w, h,
        mapping: { ...rec, kind, dimension, measure, sort: "descending" },
      })),
    };
  }
  if (template === "correlation") {
    const specs: [string, string, string, string, number, number, number, number][] = [
      ["scatter", `${m1} vs ${m2}`, m2, m1, 0, 0, 6, 4],
      ["heatmap", `${c1} × ${cats[1]?.name ?? c1}`, c1, m1, 6, 0, 6, 4],
      ["table", "Sample records", d1, m1, 0, 4, 12, 4],
    ];
    return {
      id: crypto.randomUUID(),
      name: "Correlation & Matrix",
      filters: [],
      widgets: specs.map(([kind, title, dimension, measure, x, y, w, h]) => ({
        ...newWidget(data, y),
        title, x, y, w, h,
        mapping: { ...rec, kind, dimension, measure, second: cats[1]?.name ?? m2, sort: "descending" },
      })),
    };
  }
  const specs: [string, string, string, string, number, number, number, number][] = [
    ["kpi", `Total ${m1}`, c1, m1, 0, 0, 4, 3],
    ["bar", `${m1} by ${c1}`, c1, m1, 4, 0, 8, 4],
    ["line", `${m1} over ${d1}`, d1, m1, 0, 4, 12, 4],
  ];
  return {
    id: crypto.randomUUID(),
    name: "Executive Summary",
    filters: [],
    widgets: specs.map(([kind, title, dimension, measure, x, y, w, h]) => ({
      ...newWidget(data, y),
      title, x, y, w, h,
      mapping: { ...rec, kind, dimension, measure, sort: kind === "line" ? "dimension" : "descending" },
    })),
  };
}

export async function querySchema(data: Dataset, saved: SavedQuery): Promise<Dataset> {
  const r = await query(data, "DESCRIBE (" + compileSelect(data, saved.sql) + ")");
  return { ...data, columns: r.rows.map(row => ({ name: row[0]!, type: row[1]! })) };
}

export async function widgetResult(data: Dataset, w: Widget, filters: Filter[], saved?: SavedQuery) {
  if (!w.queryId) return aggregate(data, w.mapping, filters, undefined, w.customExpr);
  if (!saved) throw new Error("Select an available saved query.");
  const schema = await querySchema(data, saved);
  const input = "(SELECT * FROM " + table(data.id) + where(data, filters) + ") AS filtered_dataset";
  return aggregate(schema, w.mapping, [], "(" + compileSelect(data, saved.sql, input) + ") AS saved_result", w.customExpr);
}
