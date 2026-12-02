import type { EChartsOption } from "echarts";
import type { Result } from "./analytics";
import { chartAxis, chartChrome, chartLegend, chartNumber, chartTooltip, type ChartTheme } from "./chart-theme";

export interface ChartVisualOptions {
  color?: string;
  labels?: boolean;
  legend?: boolean;
}

export function buildChartOption(
  result: Result,
  kind: string,
  theme: ChartTheme,
  color = theme.palette[0],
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
        itemStyle: { gapWidth: 2, borderColor: theme.surface },
        data: rows.map((_, i) => ({ name: cats[i], value: Math.max(0, values[i] ?? 0) })),
      }
    : pie
      ? { type: "pie", center: ["50%", legend ? "46%" : "50%"], radius: kind === "donut" ? ["48%", "72%"] : "72%", itemStyle: { borderWidth: 1, borderColor: theme.surface }, data: rows.map((_, i) => ({ name: cats[i], value: values[i] })) }
      : mixed
        ? { type: "heatmap", data: rows.filter(r => r[2] !== null).map(r => [xs.indexOf(r[0] ?? "NULL"), ys.indexOf(r[1] ?? "NULL"), Number(r[2])]) }
        : kind === "scatter"
          ? { type: "scatter", data: rows.map(r => r.map(Number)) }
          : kind === "box"
            ? { type: "boxplot", data: rows.map(r => r.slice(1).map(v => (v === null ? null : Number(v)))) }
            : { name: result.columns[1] ?? "Value", type: ["line", "area"].includes(kind) ? "line" : "bar", areaStyle: kind === "area" ? { opacity: .17 } : undefined, lineStyle: { width: 2 }, symbolSize: 5, showSymbol: values.length <= 30, barMaxWidth: 38, data: values };

  const cartesian = !pie && !treemap;
  const xCategory = kind !== "scatter";
  const xTheme = chartAxis(theme, xCategory), yTheme = chartAxis(theme, mixed);
  return {
    ...chartChrome(theme),
    tooltip: { ...chartTooltip(theme), trigger: pie || treemap || mixed || kind === "scatter" ? "item" : "axis" },
    legend: legend ? chartLegend(theme) : undefined,
    color: [color, ...theme.palette.slice(1)],
    grid: { left: 12, right: 16, top: 14, bottom: legend ? 30 : 10, containLabel: true },
    xAxis: cartesian ? { ...xTheme, type: xCategory ? "category" : "value", data: xCategory ? mixed ? xs : cats : undefined, axisLabel: { ...xTheme.axisLabel, formatter: xCategory ? undefined : chartNumber, overflow: "truncate", width: 85 } } : undefined,
    yAxis: cartesian ? { ...yTheme, type: mixed ? "category" : "value", data: mixed ? ys : undefined, axisLabel: { ...yTheme.axisLabel, formatter: mixed ? undefined : chartNumber, overflow: "truncate", width: mixed ? 85 : undefined } } : undefined,
    visualMap: mixed
      ? { show: false, min: Math.min(...rows.map(r => Number(r[2]))), max: Math.max(...rows.map(r => Number(r[2]))), inRange: { color: [theme.tint, color] } }
      : undefined,
    series: [{ ...series, label: { show: labels, color: theme.text, fontSize: 11 }, labelLayout: { hideOverlap: true } }],
  } as EChartsOption;
}
