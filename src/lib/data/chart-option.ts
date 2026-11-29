import type { EChartsOption } from "echarts";
import type { Result } from "./analytics";

export function buildChartOption(
  result: Result,
  kind: string,
  ink: string,
  color = "#625acb",
  labels = false,
): EChartsOption {
  const rows = result.rows;
  const cats = rows.map(r => r[0] ?? "NULL");
  const values = rows.map(r => (r[1] === null ? null : Number(r[1])));
  const pie = ["pie", "donut"].includes(kind);
  const ys = Array.from(new Set(rows.map(r => r[1] ?? "NULL")));
  const xs = Array.from(new Set(cats));
  const mixed = kind === "heatmap";
  const series = pie
    ? { type: "pie", radius: kind === "donut" ? ["42%", "70%"] : "70%", data: rows.map((_, i) => ({ name: cats[i], value: values[i] })) }
    : mixed
      ? { type: "heatmap", data: rows.filter(r => r[2] !== null).map(r => [xs.indexOf(r[0] ?? "NULL"), ys.indexOf(r[1] ?? "NULL"), Number(r[2])]) }
      : kind === "scatter"
        ? { type: "scatter", data: rows.map(r => r.map(Number)) }
        : kind === "box"
          ? { type: "boxplot", data: rows.map(r => r.slice(1).map(v => (v === null ? null : Number(v)))) }
          : { type: ["line", "area"].includes(kind) ? "line" : "bar", areaStyle: kind === "area" ? {} : undefined, data: values };

  return {
    animation: false,
    tooltip: { renderMode: "richText" },
    color: [color, "#398788", "#d58c47", "#8b65ad", "#67945d"],
    textStyle: { color: ink },
    grid: { left: 55, right: 24, top: 25, bottom: 48 },
    xAxis: pie ? undefined : { type: kind === "scatter" ? "value" : "category", data: mixed ? xs : cats, axisLabel: { color: ink } },
    yAxis: pie ? undefined : { type: mixed ? "category" : "value", data: mixed ? ys : undefined, axisLabel: { color: ink } },
    visualMap: mixed
      ? { show: false, min: Math.min(...rows.map(r => Number(r[2]))), max: Math.max(...rows.map(r => Number(r[2]))), inRange: { color: ["#efedff", color] } }
      : undefined,
    series: [{ ...series, label: { show: labels, color: ink } }],
  } as EChartsOption;
}
