import type { EChartsOption } from "echarts";

export const chartFont = '"Inter", "Segoe UI", system-ui, sans-serif';
export const chartPalette = ["#2864cb", "#16847b", "#b56b24", "#8a55b6", "#b34269", "#657b2a"];
const darkChartPalette = ["#79aaff", "#58c4b8", "#e3a162", "#bb96e0", "#ec87aa", "#abc66d"];

export const paperChart = {
  text: "#20252e", muted: "#596375", line: "#dce1e8", surface: "#ffffff", tint: "#eaf1fe", palette: chartPalette,
};
export type ChartTheme = typeof paperChart;

export function workspaceChart(element: HTMLElement): ChartTheme {
  const styles = getComputedStyle(element);
  const tile = element.closest<HTMLElement>(".ws-widget");
  const customText = tile?.style.color || styles.getPropertyValue("--db-text").trim();
  return {
    text: customText || styles.getPropertyValue("--text").trim() || paperChart.text,
    muted: customText || styles.getPropertyValue("--soft").trim() || paperChart.muted,
    line: styles.getPropertyValue("--line").trim() || paperChart.line,
    surface: tile?.style.backgroundColor || styles.getPropertyValue("--db-surface").trim() || styles.getPropertyValue("--surface").trim() || paperChart.surface,
    tint: styles.getPropertyValue("--tint").trim() || paperChart.tint,
    palette: element.closest('.ws[data-dark="true"]') ? darkChartPalette : chartPalette,
  };
}

const ticks = new Intl.NumberFormat(undefined, { maximumFractionDigits: 9, notation: "standard" });
const compactTicks = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, notation: "compact" });

export function chartNumber(value: number) {
  if (Math.abs(value) >= 10000) return compactTicks.format(value);
  if (value && Math.abs(value) < 1e-8) return value.toExponential(2);
  return ticks.format(value);
}

export function chartChrome(theme: ChartTheme): Pick<EChartsOption, "animation" | "color" | "textStyle"> {
  return { animation: false, color: [...theme.palette], textStyle: { color: theme.text, fontFamily: chartFont, fontSize: 12 } };
}

export function chartTooltip(theme: ChartTheme) {
  return {
    renderMode: "richText" as const, confine: true, backgroundColor: theme.surface, borderColor: theme.line,
    borderWidth: 1, padding: [7, 10], textStyle: { color: theme.text, fontFamily: chartFont, fontSize: 12 },
    axisPointer: { lineStyle: { color: theme.muted, type: "dashed" as const } },
  };
}

export function chartLegend(theme: ChartTheme) {
  return {
    type: "scroll" as const, bottom: 3, itemWidth: 11, itemHeight: 7, itemGap: 12,
    textStyle: { color: theme.text, fontSize: 11 }, pageTextStyle: { color: theme.text },
    pageIconColor: theme.muted, pageIconInactiveColor: theme.line, inactiveColor: theme.muted,
  };
}

export function chartAxis(theme: ChartTheme, category = false) {
  return {
    nameTextStyle: { color: theme.muted, fontSize: 11 },
    axisTick: { show: false }, axisLine: { show: category, lineStyle: { color: theme.line } },
    axisLabel: { color: theme.muted, fontSize: 11, hideOverlap: true, margin: 8 },
    splitLine: { show: !category, lineStyle: { color: theme.line } },
  };
}
