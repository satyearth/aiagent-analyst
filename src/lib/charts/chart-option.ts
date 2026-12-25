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

function finiteNumber(raw: string | null | undefined): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function finiteExtent(values: number[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return min <= max ? [min, max] : [0, 0];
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
  const unitLabel = result.columns[kind === "heatmap" ? 2 : 1] ?? "";
  const currency = unitLabel.match(/\b(INR|USD|EUR|GBP|CAD|AUD|JPY)\b/i)?.[1].toUpperCase();
  const suffix = unitLabel.includes("%") ? "%" : "";
  const valueLabel = (value: number) => chartNumber(value) + suffix;
  const details = new Intl.NumberFormat("en-US", {
    ...(currency ? { style: "currency", currency } : {}),
    maximumFractionDigits: 6,
  });
  const tooltip = {
    ...chartTooltip(theme),
    valueFormatter: (value: unknown) => typeof value === "number" ? details.format(value) + suffix : String(value ?? "—"),
  };
  const axisDate = (label: string) => {
    if (!/^\d{4}-\d{2}$/.test(label)) return label;
    const date = new Date(label + "-01T00:00:00Z");
    return Number.isNaN(date.getTime()) ? label : date.toLocaleDateString("en-US", {month:"short",year:"2-digit",timeZone:"UTC"});
  };
  const cats = rows.map(r => r[0] ?? "NULL");
  const values = rows.map(r => finiteNumber(r[1]));
  if (kind === "map") {
    const longitude = result.columns.findIndex(name => /^(lon|lng|longitude)$/i.test(name));
    const latitude = result.columns.findIndex(name => /^(lat|latitude)$/i.test(name));
    const coords = longitude >= 0 && latitude >= 0
      ? rows.flatMap(row => {
          const lon = finiteNumber(row[longitude]);
          const lat = finiteNumber(row[latitude]);
          return lon !== null && lat !== null ? [[lon, lat]] : [];
        })
      : [];
    return {
      ...chartChrome(theme),
      tooltip: chartTooltip(theme),
      geo: {map: "earth", roam: true, silent: true, itemStyle: {areaColor: theme.line, borderWidth: 0}},
      series: [{
        type: "scatter", coordinateSystem: "geo", symbolSize: 8,
        dimensions: ["Longitude", "Latitude"], itemStyle: {color: baseColor},
        data: coords,
      }],
    } as EChartsOption;
  }
  if(kind==="funnel") {
    return {...chartChrome(theme),color:palette,tooltip,series:[{
      type:"funnel",sort:"none",gap:3,label:{color:theme.text},data:cats.map((name,i)=>({name,value:values[i]??0})),
    }]} as EChartsOption;
  }
  if(kind==="bubble"){
    const bubbleData = rows.flatMap(row => {
      const x = finiteNumber(row[0]);
      const y = finiteNumber(row[1]);
      const s = finiteNumber(row[2]);
      return x !== null && y !== null && s !== null && s >= 0 ? [[x, y, s]] : [];
    });
    const [, max] = finiteExtent(bubbleData.map(d => d[2]));
    return {...chartChrome(theme),tooltip,color:palette,
      xAxis:{...chartAxis(theme),type:"value"},yAxis:{...chartAxis(theme),type:"value"},
      series:[{type:"scatter",dimensions:result.columns,data:bubbleData,
        symbolSize:(values:number[])=>max>0?Math.max(3,44*Math.sqrt(Math.max(0,values[2])/max)):6}]
    } as EChartsOption;
  }
  if (["paired-line","grouped","stacked"].includes(kind)) {
    const trend = kind==="paired-line";
    return {
      ...chartChrome(theme),color:palette,
      tooltip:{...tooltip,trigger:"axis"},
      legend:{...chartLegend(theme),show:true,top:0,bottom:undefined},
      grid:{left:8,right:16,top:36,bottom:8,containLabel:true},
      xAxis:{...chartAxis(theme,true),type:"category",data:cats,
        axisLabel:{...chartAxis(theme,true).axisLabel,hideOverlap:true,formatter:axisDate}},
      yAxis:{...chartAxis(theme),type:"value",axisLabel:{...chartAxis(theme).axisLabel,formatter:valueLabel}},
      series:result.columns.slice(1).map((name,i)=>({
        name,type:trend?"line":"bar",stack:kind==="stacked"?"total":undefined,
        symbol:"circle",symbolSize:5,barMaxWidth:32,lineStyle:{width:2.5},
        showSymbol:rows.length<=18,emphasis:{focus:"series"},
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
      yAxis:{...chartAxis(theme),type:"value",axisLabel:{...chartAxis(theme).axisLabel,formatter:valueLabel}},
      tooltip:{...chartTooltip(theme),trigger:"item",renderMode:"richText"},
      series:[{type:"custom",data:steps,encode:{x:0,y:[1,2],tooltip:3},
        renderItem:(params,api)=>{
          const [x,y]=api.coord([params.dataIndex,api.value(1)]);
          const end=api.coord([params.dataIndex,api.value(2)])[1];
          const w=Math.min(48,api.getWidth()/Math.max(8,steps.length*1.7));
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
  const heatmapData = mixed
    ? rows.flatMap(r => {
        const v = finiteNumber(r[2]);
        return v !== null ? [[xs.indexOf(r[0] ?? "NULL"), ys.indexOf(r[1] ?? "NULL"), v] as [number, number, number]] : [];
      })
    : [];
  const [heatMin, heatMax] = mixed ? finiteExtent(heatmapData.map(d => d[2])) : [0, 0];
  const horizontal = kind === "bar" && rows.length <= 12 && (rows.length >= 4 || cats.some(c=>c.length>12));
  const line = ["line", "area"].includes(kind);

  const series = treemap
    ? {
        type: "treemap",
        roam: false,
        breadcrumb: { show: false },
        itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: 6 },
        data: rows.flatMap((_, i) => {
          const v = values[i];
          return v !== null && Number.isFinite(v) ? [{ name: cats[i], value: Math.max(0, v) }] : [];
        }),
      }
    : pie
      ? {
          type: "pie",
          radius: kind === "donut" ? ["50%", "76%"] : "76%",
          padAngle: rows.length > 1 ? 1 : 0,
          itemStyle: { borderRadius: 2 },
          data: rows.map((_, i) => ({ name: cats[i], value: values[i] })),
        }
      : mixed
        ? {
            type: "heatmap",
            itemStyle: { borderRadius: 3 },
            data: heatmapData,
          }
        : kind === "scatter"
          ? {
              type: "scatter",
              symbolSize: 9,
              data: rows.flatMap(r => {
                const x = finiteNumber(r[0]);
                const y = finiteNumber(r[1]);
                return x !== null && y !== null ? [[x, y]] : [];
              }),
            }
          : kind === "box"
            ? { type: "boxplot", data: rows.map(r => r.slice(1).map(v => finiteNumber(v))) }
            : {
                name: result.columns[1] ?? "Value",
                type: line ? "line" : "bar",
                smooth: line ? smoothLines ? 0.35 : false : undefined,
                showSymbol: line ? rows.length <= 24 : undefined,
                symbol: "circle",
                symbolSize: 6,
                barMaxWidth: 32,
                itemStyle: horizontal ? { borderRadius: [0,2,2,0] } : !line ? { borderRadius: [2, 2, 0, 0] } : undefined,
                lineStyle: line ? { width: 2.5 } : undefined,
                areaStyle: kind === "area" ? { opacity: 0.14 } : undefined,
                emphasis: { focus: "self" },
                data: values,
              };

  const cartesian = !pie && !treemap;
  return {
    ...chartChrome(theme),
    color: palette,
    tooltip: line ? { ...tooltip, trigger: "axis" } : tooltip,
    legend: legend || pie ? { ...chartLegend(theme), show: true } : undefined,
    grid: { left: 4, right: 16, top: 16, bottom: legend ? 40 : 8, containLabel: true },
    xAxis: horizontal ? {
      ...chartAxis(theme), type:"value", minInterval:integerTicks ? 1 : undefined,
      axisLabel:{...chartAxis(theme).axisLabel,formatter:valueLabel,hideOverlap:true},
    } : cartesian
      ? {
          ...chartAxis(theme, kind !== "scatter"),
          type: kind === "scatter" ? "value" : "category",
          data: mixed ? xs : cats,
          axisLabel: {...chartAxis(theme,true).axisLabel, formatter: kind === "scatter" ? chartNumber : axisDate, hideOverlap: true, width: 94, overflow:"truncate" },
          splitLine: { show: kind === "scatter", lineStyle: { color: theme.line, type: "dashed" } },
        }
      : undefined,
    yAxis: horizontal ? {
      ...chartAxis(theme,true), type:"category", inverse:true, data:cats,
      axisLabel:{...chartAxis(theme,true).axisLabel,width:100,overflow:"truncate",interval:0,hideOverlap:true},
    } : cartesian
      ? {
          ...chartAxis(theme, mixed),
          type: mixed ? "category" : "value",
          minInterval: !mixed && integerTicks ? 1 : undefined,
          axisLabel: mixed ? {...chartAxis(theme,true).axisLabel,width:92,overflow:"truncate"} : { ...chartAxis(theme).axisLabel, formatter:valueLabel },
          data: mixed ? ys : undefined,
        }
      : undefined,
    visualMap: mixed
      ? {
          show: false,
          min: heatMin,
          max: heatMax,
          inRange: { color: [theme.tint, baseColor] },
        }
      : undefined,
    series: [{ ...series, label: { show: labels, color: theme.text, fontFamily: chartFont(), fontSize: 11 } }],
  } as EChartsOption;
}
