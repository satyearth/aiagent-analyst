import type { EChartsOption } from "echarts";
import type { Result } from "@/lib/analytics/analytics";
import {
  chartAxis,
  chartChrome,
  chartFont,
  chartLegend,
  chartNumber,
  chartTooltip,
  paperChart,
  type ChartTheme,
} from "@/lib/charts/chart-theme";

export interface ChartVisualOptions {
  color?: string;
  labels?: boolean;
  legend?: boolean;
}

export function buildChartOption(
  result: Result,
  kind: string,
  inkOrTheme: string | ChartTheme,
  color?: string,
  labels = false,
  legend = false,
  integerTicks = false,
  smoothLines = true,
): EChartsOption {
  const theme: ChartTheme =
    typeof inkOrTheme === "string"
      ? { ...paperChart, text: inkOrTheme || paperChart.text }
      : inkOrTheme;

  const baseColor = color ?? theme.palette[0];
  const palette = [baseColor, ...theme.palette.filter(c => c !== baseColor)];
  const rows = result.rows;
  const cats = rows.map(r => r[0] ?? "NULL");
  const values = rows.map(r => (r[1] === null ? null : Number(r[1])));
  if (["paired-line","grouped","stacked"].includes(kind)) {
    const trend = kind==="paired-line";
    return {
      ...chartChrome(theme),color:palette,
      tooltip:{...chartTooltip(theme),trigger:"axis"},
      legend:{...chartLegend(theme),show:true,top:0,bottom:undefined},
      grid:{left:8,right:16,top:40,bottom:12,containLabel:true},
      xAxis:{...chartAxis(theme,true),type:"category",data:cats,
        axisLabel:{...chartAxis(theme,true).axisLabel,hideOverlap:true}},
      yAxis:{...chartAxis(theme),type:"value",axisLabel:{...chartAxis(theme).axisLabel,formatter:chartNumber}},
      series:result.columns.slice(1).map((name,i)=>({
        name,type:trend?"line":"bar",stack:kind==="stacked"?"total":undefined,
        symbol:"circle",symbolSize:6,barMaxWidth:36,
        data:rows.map(row=>row[i+1]==null?null:Number(row[i+1]))
      }))
    } as EChartsOption;
  }
  if(kind==="waterfall"){
    let running=0;
    const steps=values.map((amount,index)=>{
      const start=index===values.length-1 ? 0 : running;
      running=start+(amount??0);
      return [index,start,running,amount??0];
    });
    return {
      ...chartChrome(theme), grid:{left:10,right:12,top:28,bottom:12,containLabel:true},
      xAxis:{...chartAxis(theme,true),type:"category",data:cats},
      yAxis:{...chartAxis(theme),type:"value",axisLabel:{...chartAxis(theme).axisLabel,formatter:chartNumber}},
      tooltip:{...chartTooltip(theme),trigger:"item",renderMode:"richText"},
      series:[{type:"custom",data:steps,encode:{x:0,y:[1,2],tooltip:3},
        renderItem:(params,api)=>{
          const [x,y]=api.coord([params.dataIndex,api.value(1)]);
          const end=api.coord([params.dataIndex,api.value(2)])[1];
          const w=Math.min(56,api.getWidth()/10);
          const value=Number(api.value(3));
          return {type:"group",children:[
            {type:"rect",shape:{x:x-w/2,y:Math.min(y,end),width:w,height:Math.abs(y-end)},style:{fill:value<0?palette[1]:baseColor}},
            {type:"text",style:{x,y:Math.min(y,end)-7,text:chartNumber(value),align:"center",verticalAlign:"bottom",fill:theme.text,fontSize:11}}
          ]};
        }
      }]
    };
  }
  const pie = ["pie", "donut"].includes(kind);
  const treemap = kind === "treemap";
  const ys = Array.from(new Set(rows.map(r => r[1] ?? "NULL")));
  const xs = Array.from(new Set(cats));
  const mixed = kind === "heatmap";
  const horizontal = kind === "bar" && rows.length <= 12 && (rows.length >= 6 || cats.some(c=>c.length>12));
  const line = ["line", "area"].includes(kind);

  const series = treemap
    ? {
        type: "treemap",
        roam: false,
        breadcrumb: { show: false },
        itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: 6 },
        data: rows.map((_, i) => ({ name: cats[i], value: Math.max(0, values[i] ?? 0) })),
      }
    : pie
      ? {
          type: "pie",
          radius: kind === "donut" ? ["50%", "76%"] : "76%",
          padAngle: rows.length > 1 ? 3 : 0,
          itemStyle: { borderRadius: 6 },
          data: rows.map((_, i) => ({ name: cats[i], value: values[i] })),
        }
      : mixed
        ? {
            type: "heatmap",
            itemStyle: { borderRadius: 3 },
            data: rows.filter(r => r[2] !== null).map(r => [xs.indexOf(r[0] ?? "NULL"), ys.indexOf(r[1] ?? "NULL"), Number(r[2])]),
          }
        : kind === "scatter"
          ? { type: "scatter", symbolSize: 9, data: rows.map(r => r.map(Number)) }
          : kind === "box"
            ? { type: "boxplot", data: rows.map(r => r.slice(1).map(v => (v === null ? null : Number(v)))) }
            : {
                name: result.columns[1] ?? "Value",
                type: line ? "line" : "bar",
                smooth: line ? smoothLines ? 0.35 : false : undefined,
                showSymbol: line ? rows.length <= 24 : undefined,
                symbol: "circle",
                symbolSize: 6,
                barMaxWidth: 46,
                itemStyle: horizontal ? { borderRadius: [0,4,4,0] } : !line ? { borderRadius: [6, 6, 3, 3] } : undefined,
                lineStyle: line ? { width: 2.25 } : undefined,
                areaStyle: kind === "area" ? { opacity: 0.14 } : undefined,
                data: values,
              };

  const cartesian = !pie && !treemap;
  return {
    ...chartChrome(theme),
    color: palette,
    tooltip: chartTooltip(theme),
    legend: legend ? { ...chartLegend(theme), show: true } : undefined,
    grid: { left: horizontal ? 8 : 24, right: 20, top: 20, bottom: legend ? 56 : 42, containLabel: true },
    xAxis: horizontal ? {
      ...chartAxis(theme), type:"value", minInterval:integerTicks ? 1 : undefined,
      axisLabel:{...chartAxis(theme).axisLabel,formatter:chartNumber,hideOverlap:true},
    } : cartesian
      ? {
          ...chartAxis(theme, kind !== "scatter"),
          type: kind === "scatter" ? "value" : "category",
          data: mixed ? xs : cats,
          splitLine: { show: kind === "scatter", lineStyle: { color: theme.line, type: "dashed" } },
        }
      : undefined,
    yAxis: horizontal ? {
      ...chartAxis(theme,true), type:"category", inverse:true, data:cats,
      axisLabel:{...chartAxis(theme,true).axisLabel,width:108,overflow:"truncate",interval:0},
    } : cartesian
      ? {
          ...chartAxis(theme, mixed),
          type: mixed ? "category" : "value",
          minInterval: !mixed && integerTicks ? 1 : undefined,
          axisLabel: mixed ? chartAxis(theme, true).axisLabel : { ...chartAxis(theme).axisLabel, formatter: chartNumber },
          data: mixed ? ys : undefined,
        }
      : undefined,
    visualMap: mixed
      ? {
          show: false,
          min: Math.min(...rows.map(r => Number(r[2]))),
          max: Math.max(...rows.map(r => Number(r[2]))),
          inRange: { color: [theme.tint, baseColor] },
        }
      : undefined,
    series: [{ ...series, label: { show: labels, color: theme.text, fontFamily: chartFont(), fontSize: 11 } }],
  } as EChartsOption;
}
