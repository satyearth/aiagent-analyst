import type { EChartsOption } from "echarts";

const fallbackChartFont = '"Geist", system-ui, -apple-system, sans-serif';

export function chartFont() {
  const font = typeof document === "undefined" ? "" : getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim();
  return font ? `${font}, ${fallbackChartFont}` : fallbackChartFont;
}
export const chartPalette = ["#3469ae","#cb480d","#137e75","#8054ac","#99670a","#447b38"];
const paletteTokens = ["--chart-2", "--chart-1", "--chart-3", "--chart-4", "--chart-5", "--chart-6"];

export const paperChart = {
  text: "#141414",
  muted: "#675f57",
  line: "#e7e5e1",
  surface: "#ffffff",
  tint: "#f5f4f2",
  palette: chartPalette,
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
    surface:
      tile?.style.backgroundColor ||
      styles.getPropertyValue("--db-surface").trim() ||
      styles.getPropertyValue("--surface").trim() ||
      paperChart.surface,
    tint: styles.getPropertyValue("--tint").trim() || paperChart.tint,
    palette: paletteTokens.map((token, index) => styles.getPropertyValue(token).trim() || chartPalette[index]),
  };
}

const ticks = new Intl.NumberFormat("en-US", { maximumFractionDigits: 9, notation: "standard" });
const compactTicks = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, notation: "compact" });

export function chartNumber(value: number) {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 10000) return compactTicks.format(value);
  if (value && Math.abs(value) < 1e-8) return value.toExponential(2);
  return ticks.format(value);
}

export function chartChrome(theme: ChartTheme): Pick<EChartsOption, "animation" | "color" | "textStyle"> {
  return {
    animation: false,
    color: [...theme.palette],
    textStyle: { color: theme.text, fontFamily: chartFont(), fontSize: 12 },
  };
}

export function chartTooltip(theme: ChartTheme) {
  return {
    renderMode: "richText" as const,
    confine: true,
    backgroundColor: theme.surface,
    borderColor: theme.line,
    borderWidth: 1,
    padding: [8, 12],
    textStyle: { color: theme.text, fontFamily: chartFont(), fontSize: 12 },
    axisPointer: { lineStyle: { color: theme.muted, type: "dashed" as const } },
  };
}

export function chartLegend(theme: ChartTheme) {
  return {
    type: "scroll" as const,
    bottom: 2,
    icon: "circle" as const,
    itemWidth: 8,
    itemHeight: 8,
    itemGap: 16,
    textStyle: { color: theme.muted, fontSize: 12, fontFamily: chartFont() },
    pageTextStyle: { color: theme.text },
    pageIconColor: theme.muted,
    pageIconInactiveColor: theme.line,
    inactiveColor: theme.muted,
  };
}

export function chartAxis(theme: ChartTheme, category = false) {
  return {
    nameTextStyle: { color: theme.muted, fontSize: 12, fontFamily: chartFont() },
    axisTick: { show: false },
    axisLine: { show: false },
    axisLabel: { color: theme.muted, fontSize: 12, fontFamily: chartFont(), hideOverlap: true, margin: 8 },
    splitLine: { show: !category, lineStyle: { color: theme.line, type: "dashed" as const } },
  };
}
