import type { EChartsOption } from "echarts";
import type { Result } from "./analytics";

export interface ChartVisualOptions {
  color?: string;
  labels?: boolean;
  legend?: boolean;
}

export function buildChartOption(
  result: Result,
  kind: string,
  ink: string,
  color = "#625acb",
  labels = false,
  legend = false,
): EChartsOption {
  const rows = result.rows;
  const cats = rows.map(r => r[0] ?? "NULL");
  const values = rows.map(r => (r[1] === null ? null : Number(r[1])));
  const pie = ["pie", "donut"].includes(kind);
  const treemap = kind === "treemap";
  const ys = Array.from(new Set(rows.map(r => r[1] ?? "NULL")));
  const xs = Array.from(new Set(cats));
  const mixed = kind === "heatmap";

  const series = treemap
    ? {
        type: "treemap",
        roam: false,
        breadcrumb: { show: false },
        data: rows.map((_, i) => ({ name: cats[i], value: Math.max(0, values[i] ?? 0) })),
      }
    : pie
      ? { type: "pie", radius: kind === "donut" ? ["42%", "70%"] : "70%", data: rows.map((_, i) => ({ name: cats[i], value: values[i] })) }
      : mixed
        ? { type: "heatmap", data: rows.filter(r => r[2] !== null).map(r => [xs.indexOf(r[0] ?? "NULL"), ys.indexOf(r[1] ?? "NULL"), Number(r[2])]) }
        : kind === "scatter"
          ? { type: "scatter", data: rows.map(r => r.map(Number)) }
          : kind === "box"
            ? { type: "boxplot", data: rows.map(r => r.slice(1).map(v => (v === null ? null : Number(v)))) }
            : { name: result.columns[1] ?? "Value", type: ["line", "area"].includes(kind) ? "line" : "bar", areaStyle: kind === "area" ? {} : undefined, data: values };

  const cartesian = !pie && !treemap;
  return {
    animation: false,
    tooltip: { renderMode: "richText" },
    legend: legend ? { show: true, bottom: 0, textStyle: { color: ink } } : undefined,
    color: [color, "#398788", "#d58c47", "#8b65ad", "#67945d"],
    textStyle: { color: ink },
    grid: { left: 55, right: 24, top: 25, bottom: legend ? 64 : 48 },
    xAxis: cartesian ? { type: kind === "scatter" ? "value" : "category", data: mixed ? xs : cats, axisLabel: { color: ink } } : undefined,
    yAxis: cartesian ? { type: mixed ? "category" : "value", data: mixed ? ys : undefined, axisLabel: { color: ink } } : undefined,
    visualMap: mixed
      ? { show: false, min: Math.min(...rows.map(r => Number(r[2]))), max: Math.max(...rows.map(r => Number(r[2]))), inRange: { color: ["#efedff", color] } }
      : undefined,
    series: [{ ...series, label: { show: labels, color: ink } }],
  } as EChartsOption;
}
