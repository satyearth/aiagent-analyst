import type { EChartsOption } from "echarts";
import { charts, themes, type Visualization, type VizOverlay, type VizStyle, type Zone } from "./visualization-config";
import type { VizResult } from "./visualization-query";
import { chartAxis, chartChrome, chartFont, chartLegend, chartTooltip, paperChart, type ChartTheme } from "./chart-theme";
import {defaultForecastOptions,forecast,nextForecastPeriod,regularForecastSeries,type ForecastPeriod} from "./module7-forecast-math";

type Cell=string|null;
type Row=Cell[];
type Coordinates=[number,number];
type Payload=Record<string,unknown>;
const str=(v:Cell|undefined)=>v??"Missing";
const numericCell=(v:Cell|undefined)=>v==null||!Number.isFinite(Number(v))?null:Number(v);
const round=(n:number,d=4)=>Number(n.toPrecision(d));
const uniq=<T,>(xs:T[])=>[...new Set(xs)];
const safe=(s:string)=>s.replace(/[{}]/g,ch=>ch==="{"?"｛":"｝");
const numbers=(xs:Cell[])=>xs.flatMap(x=>{const n=numericCell(x);return n===null?[]:[n];});
const median=(xs:number[],p=.5)=>{const sorted=[...xs].sort((a,b)=>a-b),i=(sorted.length-1)*p;return sorted[Math.floor(i)]+(sorted[Math.ceil(i)]-sorted[Math.floor(i)])*(i-Math.floor(i));};
export function formatVizNumber(value:number,style:VizStyle){
  if(style.format==="scientific")return (style.prefix??"")+value.toExponential(style.digits??2)+(style.suffix??"");
  const digits=style.format==="integer"?0:style.digits??2;
  const opt:Intl.NumberFormatOptions={maximumFractionDigits:digits};
  if(style.format==="currency"){opt.style="currency";opt.currency=style.currency??"USD";}
  if(style.format==="compact")opt.notation="compact";
  if(style.format==="percentage")opt.style="percent";
  try{return (style.prefix??"")+new Intl.NumberFormat(style.locale,opt).format(style.format==="percentage"?value/100:value)+(style.suffix??"");}
  catch{return String(value);}
}
function withOpacity(hex:string,value:number){
  return hex+Math.round(value*255).toString(16).padStart(2,"0");
}
function paletteFor(style:VizStyle, theme:ChartTheme){
  return style.colors?.length ? style.colors : style.theme === "Professional" ? theme.palette : themes[style.theme as keyof typeof themes] ?? theme.palette;
}
function linear(values:{x:number;y:number}[]){
  const mx=values.reduce((s,v)=>s+v.x,0)/values.length,my=values.reduce((s,v)=>s+v.y,0)/values.length;
  const sum=values.reduce((s,v)=>s+(v.x-mx)**2,0);
  const slope=values.reduce((s,v)=>s+(v.x-mx)*(v.y-my),0)/sum;
  return {slope, intercept:my-slope*mx};
}
export function chartForecast(input:VizResult,config:Visualization):{note:string;labels?:string[];future?:number[];bands?:number[];label?:string}|undefined{
  const spec=config.overlays.find(o=>o.kind==="forecast");if(!spec)return undefined;
  const index=input.columns.findIndex(c=>c.zone==="category"),measure=input.columns.findIndex(c=>c.zone==="value");
  const period=input.columns[index]?.binding.period?.replace("fiscal-","") as ForecastPeriod|undefined;
  if(!["line","area"].includes(config.kind)||!period||config.options.sort!=="category"||input.truncated||input.sampled||input.columns.filter(c=>c.zone==="category").length!==1||input.columns.filter(c=>c.zone==="value").length!==1||input.columns.some(c=>["series","facet"].includes(c.zone)))
    return {note:"Forecast needs one complete chronological date hierarchy and one numeric series."};
  try{
    const inputRows=input.result.rows.map(row=>({period:row[index]??"",value:numericCell(row[measure])}));
    if(inputRows.some(p=>!/^\d{4}-\d{2}-\d{2}$/.test(p.period)))return {note:"Forecast needs explicit date periods."};
    const {series}=regularForecastSeries(inputRows,period,false);
    const horizon=Math.min(24,Math.max(1,Math.trunc(spec.value??3)));
    const model=forecast(series.map(p=>p.value),{...defaultForecastOptions,horizon});
    let last=series.at(-1)!.period;
    const future=model.future.map(()=>last=nextForecastPeriod(last,period));
    return {...model,labels:future,label:spec.label??"Linear forecast",note:model.bands?"Forecast includes an approximate 95% prediction interval.":"Forecast is a linear projection. The history is too short for a supported interval."};
  }catch(e){return {note:e instanceof Error?e.message:String(e)};}
}
function planOverlays(overlays:VizOverlay[],values:(number|null)[],target:number|null,categories:string[]){
  const ys=values.filter(x=>x!==null);
  const line:Payload[]=[],area:Payload[][]=[],points:Payload[]=[],series:Payload[]=[];
  if(!ys.length)return {line,area,points,series};
  for(const overlay of overlays){
    const {kind,value,end,category,color}=overlay, name=overlay.label||kind;
    const key=category??categories[0];
    const push=(n:number)=>{if(Number.isFinite(n))line.push({name,yAxis:n,lineStyle:{color,type:"dashed"},label:{formatter:safe(name)}});};
    const location=(v:number,index:number)=>{if(index>=0)points.push({name,coord:[categories[index],v],value:v,itemStyle:{color},label:{formatter:safe(name)}});};
    switch(kind){
      case "average":push(ys.reduce((a,b)=>a+b,0)/ys.length);break;
      case "median":push(median(ys));break;
      case "min":push(Math.min(...ys));break;
      case "max":push(Math.max(...ys));break;
      case "target":if(target!==null)push(target);break;
      case "constant":if(value!==undefined)push(value);break;
      case "percentile":push(median(ys,Math.max(0,Math.min(1,(value??90)/100))));break;
      case "band":if(value!==undefined&&end!==undefined)area.push([{name,yAxis:value,itemStyle:{color,opacity:.14}},{yAxis:end}]);break;
      case "note":case "highlight":{const index=categories.indexOf(key),v=values[index];if(v!=null)location(v,index);break;}
      case "event":if(categories.includes(key))line.push({name,xAxis:key,lineStyle:{color,type:"dotted"},label:{formatter:safe(name)}});break;
      case "peak":case "trough":{const v=kind==="peak"?Math.max(...ys):Math.min(...ys);location(v,values.indexOf(v));break;}
      case "moving":{
        const w=Math.min(90,Math.max(2,Math.trunc(value??3)));
        series.push({name,type:"line",symbol:"none",lineStyle:{type:"dashed",color},
          data:values.map((_,i)=>{const a=values.slice(i-w+1<0?0:i-w+1,i+1).filter(x=>x!==null);return a.length===w?a.reduce((s,x)=>s+x,0)/w:null;})});
        break;
      }
      case "trend":case "regression":{
        const {slope,intercept}=linear(values.flatMap((y,x)=>y===null?[]:[{x,y}]));
        if(!Number.isFinite(slope))break;
        series.push({name,type:"line",symbol:"none",lineStyle:{type:"dashed",color},data:values.map((_,i)=>intercept+slope*i)});
        break;
      }
    }
  }
  return {line,area,points,series};
}
function flow(rows:Row[],source:number,target:number,value:number){
  const nodes=new Set<string>(),links=new Map<string,{source:string;target:string;value:number}>(),adj=new Map<string,string[]>();
  for(const row of rows){
    const a=row[source],b=row[target],w=numericCell(row[value]);
    if(a===null||b===null||w===null)continue;
    if(a===b||w<=0)throw new Error("Sankey links require distinct nodes and positive weights.");
    nodes.add(a);nodes.add(b);
    const key=JSON.stringify([a,b]),current=links.get(key);
    if(current)current.value+=w;
    else {links.set(key,{source:a,target:b,value:w});adj.set(a,[...(adj.get(a)??[]),b]);}
  }
  if(nodes.size>120)throw new Error("Limit the Sankey to at most 120 nodes.");
  const color=new Map<string,number>();
  function visit(node:string){
    if(color.get(node)===1)throw new Error("Sankey links contain a cycle. Filter or remap the nodes.");
    if(color.get(node)===2)return;
    color.set(node,1);for(const next of adj.get(node)??[])visit(next);color.set(node,2);
  }
  for(const node of nodes)visit(node);
  if(!links.size)throw new Error("No usable Sankey links remain.");
  return {data:[...nodes].map(name=>({name})),links:[...links.values()]};
}

export function visualizationOption(input:VizResult,config:Visualization,theme:ChartTheme=paperChart,selected:ReadonlySet<string>=new Set()):EChartsOption{
  const {style,kind}=config, {columns,result}=input, rows=result.rows;
  const at=(role:Zone)=>columns.findIndex(c=>c.zone===role), all=(role:Zone)=>columns.flatMap((c,i)=>c.zone===role?[i]:[]);
  const first=at("category"),value=at("value"),legend=at("series"),facet=at("facet"),detail=at("detail"),target=at("target"),secondary=at("secondary");
  const dateLabels=(label:string)=>{
    if(style.dateFormat==="year"&&/^\d{4}-/.test(label))return label.slice(0,4);
    if(style.dateFormat==="month"&&/^\d{4}-\d{2}/.test(label))return label.slice(0,7);
    return label;
  };
  const labelOf=(r:Row)=>all("category").map(i=>str(r[i])).join(" / ")||"Value";
  const labels=uniq(rows.map(labelOf)),colors=paletteFor(style,theme),text=style.text??theme.text;
  const chartStyle={...theme,text,muted:style.text??theme.muted,surface:style.background??theme.surface};
  const sums=rows.map(r=>numericCell(r[value])),finite=sums.filter(n=>n!==null);
  const order=[...finite].sort((a,b)=>b-a);
  for(const rule of config.rules){
    const a=Number(rule.value),b=Number(rule.to);
    if(["greater","less","equal","top","bottom","between","band"].includes(rule.op)&&(!rule.value.trim()||!Number.isFinite(a)))throw new Error("Set a finite value for the "+rule.op+" color rule.");
    if(["between","band"].includes(rule.op)&&(!rule.to?.trim()||!Number.isFinite(b)||a>b))throw new Error("Set ordered numeric bounds for the color rule.");
    if(["top","bottom"].includes(rule.op)&&(!Number.isInteger(a)||a<1))throw new Error("Top and bottom color rules require a positive count.");
  }
  const positive=["pie","donut","pareto","funnel","treemap"].includes(kind);
  if(positive&&rows.length){
    if(finite.some(n=>n<0)||!finite.some(n=>n>0))throw new Error(charts[kind].label+" requires nonnegative values and a positive total.");
    if(["pie","donut"].includes(kind)&&(labels.length>16||input.truncated))throw new Error("Pie and donut charts require at most 16 complete categories. Filter or combine the remainder.");
    if(["pie","donut","funnel","pareto"].includes(kind)&&labels.length!==rows.length)throw new Error("Use one result per category for this chart.");
  }
  const fmt=(n:number)=>formatVizNumber(n,style);
  const valueColor=(n:number|null,key:string,i:number,t:number|null=null)=>{
    let selectedColor=style.variant==="diverging"&&n!==null?colors[n<0?2%colors.length:0]:colors[i%colors.length],valueFound=false;
    if(n!==null){
      for(const rule of config.rules){
        const a=rule.value===""?NaN:Number(rule.value),b=Number(rule.to);
        const match={
          greater:n>a,less:n<a,equal:n===a,between:n>=a&&n<=b,band:n>=a&&n<=b,
          "above-target":t!==null&&n>t,"below-target":t!==null&&n<t,positive:n>0,negative:n<0,
          top:n>=order[Math.max(0,Math.min(order.length-1,Math.trunc(a)-1))],bottom:n<=order[Math.max(0,order.length-Math.max(1,Math.trunc(a)))],
          category:key===rule.value,gradient:true,
        }[rule.op];
        if(!match)continue;
        selectedColor=rule.color;
        if(rule.op==="gradient"){const low=order.at(-1)??n,high=order[0]??n;return withOpacity(selectedColor,(style.opacity??1)*(.25+.75*(high===low?1:(n-low)/(high-low))));}
        valueFound=true;
        break;
      }
    }
    const alpha=(style.opacity??1)*(selected.size&&!selected.has(key) ? .38 : 1);
    if(style.gradient&&!valueFound)return {type:"linear",x:0,y:0,x2:0,y2:1,colorStops:[{offset:0,color:withOpacity(selectedColor,alpha)},{offset:1,color:withOpacity(selectedColor,alpha*.32)}]};
    return withOpacity(selectedColor,alpha);
  };
  const dataLabel={show:style.labels,color:style.labelColor??text,fontSize:style.labelSize??11,
    position:style.labelPosition==="outside"?"outside":style.labelPosition??"top",
    ...(kind!=="treemap"&&!style.labelColor&&style.labelPosition==="inside"?{backgroundColor:chartStyle.surface,borderRadius:3,padding:[2,4]}:{}),
    overflow:"truncate",formatter:(p:{name:string;value:unknown;percent?:number})=>{
      if(style.labelKind==="category")return safe(p.name??"");
      if(style.labelKind==="percent"&&p.percent!==undefined)return p.percent.toFixed(style.digits??1)+"%";
      const v=Array.isArray(p.value)?p.value.at(-1):p.value;
      if(typeof v!=="number"||!Number.isFinite(v))return "";
      if(style.labelKind==="percent"){
        if(config.options.calculation==="percent"||style.variant==="percent")return v.toFixed(style.digits??1)+"%";
        const total=finite.reduce((sum,n)=>sum+n,0);
        return input.truncated||input.sampled||!total?"":(100*v/total).toFixed(style.digits??1)+"%";
      }
      return fmt(v);
    }};
  const insideLabel={...dataLabel,show:true,position:"inside",...(!style.labelColor?{backgroundColor:chartStyle.surface,borderRadius:3,padding:[2,4]}:{})};
  const legendPos=style.legendPosition??"bottom", axes:{x?:Payload|Payload[];y?:Payload|Payload[]}={};
  const legends:Payload={...chartLegend(chartStyle),show:style.legend,bottom:undefined,[legendPos]:5,orient:style.legendOrientation??(["left","right"].includes(legendPos)?"vertical":"horizontal"),
    textStyle:{color:style.legendColor??text,fontSize:style.legendSize??11}};
  const g=(axis:"x"|"y"|"y2",type:string,name:string,items?:string[],axisValues:number[]=[])=>{
    const s=style[axis];
    if(s?.min!==undefined&&s.max!==undefined&&s.min>=s.max)throw new Error("Axis minimum must be smaller than maximum.");
    if(s?.log&&(type!=="value"||!axisValues.length||axisValues.some(v=>v<=0)||(s.min??1)<=0||(s.max??1)<=0))throw new Error("A logarithmic scale requires strictly positive values and bounds.");
    const axisChrome=chartAxis(chartStyle,type==="category");
    return {...axisChrome,type:s?.log?"log":type,show:s?.show??true,data:items,name:s?.title??name,nameLocation:"middle",
      nameGap:axis==="x"?34:(type==="category"?70:46),min:s?.min,max:s?.max,interval:s?.interval,inverse:s?.inverse,
      axisLabel:{...axisChrome.axisLabel,rotate:s?.rotation??0,formatter:type==="value"?fmt:dateLabels,overflow:"truncate",width:type==="category"?(axis==="y"?60:95):undefined},
      splitLine:{show:s?.grid??type==="value",lineStyle:{color:s?.gridColor??chartStyle.line,type:s?.gridStyle??"dashed"}}};
  };
  let series:Payload[]=[], visualMap:Payload|undefined,radar:Payload|undefined,grid:Payload|Payload[]|undefined, zoom:Payload[]|undefined,brush:Payload|undefined;
  const baseGrid={left:style.legend&&legendPos==="left"?75:30,right:style.legend&&legendPos==="right"?75:29,top:(style.margin??0)+(style.legend&&legendPos==="top"?36:18),bottom:(style.margin??0)+(style.legend&&legendPos==="bottom"?56:35),containLabel:true};
  const ordinary=["bar","column","line","area","stacked","combo"].includes(kind);
  const horizontal=kind==="bar"||kind==="stacked";
  const valueColumns=all("value");
  const colored=(r:Row,i:number,index=value)=>{
    const n=numericCell(r[index]),key=labelOf(r);
    return {name:key,value:n, rowIndex:i,itemStyle:{color:valueColor(n,key,legend>=0?0:i,numericCell(r[target]))}};
  };
  switch(kind){
    case "pie":case "donut":
      series=[{type:"pie",name:columns[value]?.name,center:[legendPos==="left"&&style.legend?"60%":legendPos==="right"&&style.legend?"40%":"50%",legendPos==="bottom"&&style.legend?"46%":legendPos==="top"&&style.legend?"55%":"50%"],radius:kind==="donut"?[(style.inner??50)+"%","76%"]:"76%",
        padAngle:rows.length>1?3:0,itemStyle:{borderRadius:6},
        data:rows.flatMap((r,i)=>numericCell(r[value])===null?[]:[colored(r,i)]),label:dataLabel,stillShowZeroSum:false,avoidLabelOverlap:true}];break;
    case "treemap":{
      const nodes=new Map<string,Payload[]>();
      rows.forEach((r,i)=>{if(numericCell(r[value])===null)return;const parent=labelOf(r);nodes.set(parent,[...(nodes.get(parent)??[]),{...colored(r,i),name:detail>=0?str(r[detail]):parent}]);});
      series=[{type:"treemap",breadcrumb:{show:detail>=0,itemStyle:{color:chartStyle.surface,borderColor:chartStyle.line,textStyle:{color:text}}},roam:true,
        label:{...dataLabel,show:true,position:"inside",...(!style.labelColor?{textBorderColor:chartStyle.surface,textBorderWidth:2}:{})},
        data:detail>=0?[...nodes].map(([name,children])=>({name,children})):[...nodes.values()].flat(),levels:[{itemStyle:{borderColor:chartStyle.surface,gapWidth:2}},{upperLabel:{show:detail>=0,height:20,color:paperChart.text}}]}];break;
    }
    case "funnel":{
      const stages=rows.flatMap((r,i)=>numericCell(r[value])===null?[]:[colored(r,i)]);
      const ordered=config.options.sort==="ascending"?"ascending":config.options.sort==="descending"?"descending":"none";
      if(ordered==="none"&&stages.some((point,i)=>i>0&&(point.value??0)>(stages[i-1].value??0)))throw new Error("Funnel stages must be non-increasing in the selected order. Change the stage order or review values.");
      series=[{type:"funnel",name:columns[value]?.name,left:"12%",width:"76%",gap:3,sort:ordered,label:insideLabel,itemStyle:{borderColor:chartStyle.surface},data:stages}];break;
    }
    case "sankey":series=[{type:"sankey",...flow(rows,at("source"),at("destination"),value),nodeWidth:style.width??16,nodeGap:style.gap??10,
      label:{color:text},lineStyle:{color:"gradient",opacity:style.opacity??.45},emphasis:{focus:"adjacency"}}];break;
    case "gauge":{
      const n=finite[0],max=style.max??100,min=style.min??0;
      if(rows.length!==1||n===undefined||min>=max||n<min||n>max)throw new Error("A gauge needs one finite value inside its configured minimum and maximum.");
      const bands=(style.thresholds??[]).filter(v=>v>min&&v<max).sort((a,b)=>a-b);
      const goal=target>=0?numericCell(rows[0][target]):null;
      if(goal!==null&&(goal<min||goal>max))throw new Error("The gauge target must be within its configured scale.");
      series=[{type:"gauge",min,max,data:[{value:n,name:columns[value]?.name},...goal===null?[]:[{value:goal,name:"Target",itemStyle:{color:colors[2]},detail:{show:false},title:{show:false}}]],axisLine:{lineStyle:{width:9,color:[...bands,max].map((v,i)=>[(v-min)/(max-min),colors[i%colors.length]])}},
        axisLabel:{color:chartStyle.muted,fontSize:10,formatter:fmt},axisTick:{lineStyle:{color:chartStyle.muted}},splitLine:{lineStyle:{color:chartStyle.muted}},
        detail:{formatter:fmt,color:text,fontSize:23},title:{color:text,fontSize:12},progress:{show:!bands.length}}];break;
    }
    case "kpi":{
      const n=finite[0];
      if(rows.length!==1||n===undefined)throw new Error("A KPI needs a single finite result. Choose an aggregation or filter to one row.");
      const goal=target>=0?numericCell(rows[0][target]):null;
      return {animation:false,backgroundColor:style.background,graphic:[
        {type:"text",left:"center",top:"32%",style:{text:fmt(n),fontFamily:chartFont(),fontSize:34,fontWeight:650,fill:text}},
        {type:"text",left:"center",top:"55%",style:{text:safe(columns[value]?.name??"Value"),fontFamily:chartFont(),fontSize:13,fill:chartStyle.muted}},
        ...(goal===null?[]:[{type:"text" as const,left:"center",top:"68%",style:{text:"Target "+fmt(goal)+"  ·  Difference "+fmt(n-goal),fontFamily:chartFont(),fontSize:12,fill:chartStyle.muted}}]),
      ]};
    }
    case "radar":{
      if(labels.length<3||labels.length>24)throw new Error("A radar chart needs three to 24 categories.");
      const groups=uniq(rows.map(r=>legend<0?"":str(r[legend])));
      if(groups.length>20)throw new Error("Radar supports up to 20 series.");
      const maximum=Math.max(...finite),minimum=Math.min(...finite);
      radar={indicator:labels.map(name=>({name,max:maximum===minimum?maximum+1:maximum,min:Math.min(0,minimum)})),axisName:{color:text,fontSize:11},axisLine:{lineStyle:{color:chartStyle.line}},splitLine:{lineStyle:{color:chartStyle.line}},splitArea:{areaStyle:{color:[chartStyle.surface,chartStyle.tint]}}};
      series=[{type:"radar",data:groups.flatMap(group=>valueColumns.map(i=>({name:group||columns[i].name,value:labels.map(label=>numericCell(rows.find(r=>labelOf(r)===label&&(legend<0||str(r[legend])===group))?.[i]))}))),label:dataLabel}];break;
    }
    case "scatter":case "bubble":{
      const x=at("x"),y=at("y"),size=at("size"),groups=uniq(rows.map(r=>legend<0?columns[y].name:str(r[legend])));
      if(groups.length>24)throw new Error("Scatter charts support up to 24 series.");
      const xs=numbers(rows.map(r=>r[x])),ys=numbers(rows.map(r=>r[y])),sizes=size<0?[]:numbers(rows.map(r=>r[size]));
      if(sizes.some(n=>n<0))throw new Error("Bubble size requires nonnegative values.");
      const maxSize=Math.max(1,...sizes);
      axes.x=g("x","value",columns[x].name,undefined,xs);axes.y=g("y","value",columns[y].name,undefined,ys);
      series=groups.map((name,index)=>({type:"scatter",name,symbol:style.marker,
        symbolSize:(point:(number|null)[])=>size<0?style.markerSize??7:4+Math.sqrt((point[2]??0)/maxSize)*((style.maxBubble??40)-4),
        data:rows.flatMap((r,i)=>{
          const xValue=numericCell(r[x]),yValue=numericCell(r[y]),weight=size<0?0:numericCell(r[size]);
          if(xValue===null||yValue===null||weight===null||(legend>=0&&str(r[legend])!==name))return [];
          return [{value:size<0?[xValue,yValue]:[xValue,yValue,weight],rowIndex:i,itemStyle:{color:valueColor(yValue,name,index)}}];
        })}));
      const pairs=rows.flatMap(r=>{const a=numericCell(r[x]),b=numericCell(r[y]);return a===null||b===null?[]:[{x:a,y:b}];});
      if(config.overlays.some(v=>["regression","trend"].includes(v.kind))&&pairs.length>=2){
        const {slope,intercept}=linear(pairs),lo=Math.min(...pairs.map(p=>p.x)),hi=Math.max(...pairs.map(p=>p.x));
        if(Number.isFinite(slope))series.push({name:"Linear fit",type:"line",symbol:"none",lineStyle:{type:"dashed"},data:[[lo,intercept+slope*lo],[hi,intercept+slope*hi]]});
      }
      zoom=[{type:"inside",xAxisIndex:0},{type:"inside",yAxisIndex:0}];
      brush={toolbox:["rect","polygon","clear"],brushMode:"multiple",xAxisIndex:0,yAxisIndex:0};break;
    }
    case "heatmap":{
      const ys=uniq(rows.map(r=>str(r[detail])));
      if(labels.length*ys.length>5000)throw new Error("The heatmap grid exceeds 5,000 cells. Reduce category counts.");
      axes.x=g("x","category",columns[first].name,labels);axes.y=g("y","category",columns[detail].name,ys);
      visualMap={min:style.min??Math.min(...finite),max:style.max??Math.max(...finite),calculable:true,orient:"horizontal",bottom:0,left:"center",textStyle:{color:text},
        inRange:{color:[style.low??chartStyle.tint,style.high??colors[0]]}};
      series=[{type:"heatmap",data:rows.flatMap((r,i)=>{const v=numericCell(r[value]);return v===null?[]:[{value:[labels.indexOf(labelOf(r)),ys.indexOf(str(r[detail])),v],rowIndex:i}];}),label:dataLabel}];break;
    }
    case "box":
      axes.x=g("x","category",columns[0].name,labels);axes.y=g("y","value","Value",undefined,rows.flatMap(r=>numbers(r.slice(1))));
      series=[{type:"boxplot",name:"Distribution",data:rows.map((r,i)=>({value:r.slice(1).map(numericCell),rowIndex:i})),itemStyle:{color:colors[0],borderColor:colors[0]}}];break;
    case "candlestick":{
      if(rows.length!==labels.length)throw new Error("Candlesticks require one row per ordered period.");
      const values=rows.map((r,i)=>{
        const values=["open","close","low","high"].map(role=>numericCell(r[at(role as Zone)]));
        const [open,close,low,high]=values;
        if(open===null||close===null||low===null||high===null||low>Math.min(open,close)||high<Math.max(open,close))throw new Error("Check OHLC values. Low must be at or below open and close, and high must be at or above them.");
        return {value:values,rowIndex:i};
      });
      axes.x=g("x","category",columns[first].name,labels);axes.y=g("y","value","Price range",undefined,values.flatMap(r=>r.value.filter(v=>v!==null)));
      series=[{type:"candlestick",data:values,itemStyle:{color:style.high??colors[1],borderColor:style.high??colors[1],color0:style.low??colors[2],borderColor0:style.low??colors[2]}}];break;
    }
    case "waterfall":{
      let running=0;
      const actual=rows.map((r,i)=>{const n=numericCell(r[value]);if(n===null)return {rowIndex:i,value:[i,null,null,null]};const previous=running;running+=n;return {rowIndex:i,value:[i,previous,running,n]};});
      const cats=[...labels];
      if(style.total){cats.push("Total");actual.push({rowIndex:-1,value:[cats.length-1,0,running,running]});}
      axes.x=g("x","category",columns[first].name,cats);axes.y=g("y","value",columns[value].name,undefined,actual.flatMap(p=>p.value.slice(1,3).filter(v=>v!==null)));
      series=[{type:"custom",name:columns[value].name,data:actual,encode:{x:0,y:[1,2],tooltip:3},
        renderItem:(_:unknown,api:{value:(i:number)=>number;coord:(v:Coordinates)=>Coordinates;size:(v:Coordinates)=>Coordinates})=>{
          const start=api.value(1),end=api.value(2);if(!Number.isFinite(start)||!Number.isFinite(end))return;
          const a=api.coord([api.value(0),start]),b=api.coord([api.value(0),end]),w=Math.abs(api.size([1,0])[0])*.6;
          return {type:"rect",shape:{x:a[0]-w/2,y:Math.min(a[1],b[1]),width:w,height:Math.max(1,Math.abs(a[1]-b[1]))},style:{fill:end<start?colors[2]:colors[0]}};
        }}];break;
    }
    case "bullet":{
      const names=first<0?rows.map((_,i)=>"Value "+(i+1)):rows.map(labelOf);
      const targets=numbers(rows.map(r=>r[target]));
      if(targets.length!==rows.length)throw new Error("Each bullet row needs a finite target.");
      const bound=style.max??Math.max(0,...finite,...targets)*1.15;
      const bands=[...(style.thresholds??[])].sort((a,b)=>a-b).filter(n=>n<bound);
      axes.x=g("x","value",columns[value].name,undefined,[...finite,...targets]);axes.y=g("y","category","",names);
      series=[...([...bands,bound].reverse().map((v,i)=>({type:"bar",name:"Band",silent:true,barGap:"-100%",barWidth:20,data:rows.map(()=>v),itemStyle:{color:withOpacity(colors[0],.1+i*.10)}}))),
        {type:"bar",name:columns[value].name,barGap:"-100%",barWidth:9,data:rows.map((r,i)=>colored(r,i)),label:dataLabel},
        {type:"scatter",name:columns[target].name,symbol:"rect",symbolSize:[3,24],data:rows.map((r,i)=>({value:[numericCell(r[target]),i],rowIndex:i})),itemStyle:{color:text}}];break;
    }
    case "pareto":{
      const ranked=rows.map((r,i)=>({r,i})).sort((a,b)=>(numericCell(b.r[value])??0)-(numericCell(a.r[value])??0));
      const total=finite.reduce((a,b)=>a+b,0);
      let sum=0;
      axes.x=g("x","category",columns[first].name,ranked.map(({r})=>labelOf(r)));
      axes.y=[g("y","value",columns[value].name,undefined,finite),{...g("y2","value","Cumulative %",undefined,[100]),min:0,max:100}];
      series=[{type:"bar",name:columns[value].name,data:ranked.map(({r,i})=>colored(r,i)),label:dataLabel},
        {type:"line",name:"Cumulative share",yAxisIndex:1,data:ranked.map(({r,i})=>({value:100*(sum+=numericCell(r[value])??0)/total,rowIndex:i}))}];break;
    }
    case "histogram":{
      axes.x=g("x","category","Bin start",rows.map(r=>String(round(Number(r[0])))));
      axes.y=g("y","value","Frequency",undefined,numbers(rows.map(r=>r[1])));
      series=[{type:"bar",name:"Frequency",barCategoryGap:0,data:rows.map((r,i)=>({value:Number(r[1]),rowIndex:i})),label:dataLabel}];break;
    }
    default:
      if(ordinary){
        if(kind==="stacked"&&horizontal&&style.variant==="diverging")throw new Error("Use a regular bar for a signed diverging chart.");
        const groups=uniq(rows.map(r=>legend<0?"":str(r[legend])));
        const panes=facet<0?[""] :uniq(rows.map(r=>str(r[facet])));
        if(groups.length>24||panes.length>8)throw new Error("Limit this chart to 24 series and eight small multiples.");
        if(style.variant==="percent"&&finite.some(v=>v<0))throw new Error("Percent stacks require nonnegative values.");
        const spark=style.variant==="sparkline";
        const cats=[...labels],forecast=kind==="line"||kind==="area";
        const projection=forecast?chartForecast(input,config):undefined;
        if(projection?.labels)cats.push(...projection.labels);
        const catAxis=()=>({...g(horizontal?"y":"x","category",columns[first]?.name??"Category",cats),show:!spark&&(style[horizontal?"y":"x"]?.show??true),inverse:horizontal?(style.y?.inverse??true):style.x?.inverse});
        const valAxis=()=>({...g(horizontal?"x":"y","value",columns[value]?.name??"Value",undefined,finite),show:!spark&&(style[horizontal?"x":"y"]?.show??true)});
        const firstAxes=panes.map((_,i)=>({...catAxis(),gridIndex:i})),secondAxes=panes.map((_,i)=>({...valAxis(),gridIndex:i}));
        axes.x=horizontal?secondAxes:firstAxes;axes.y=horizontal?firstAxes:secondAxes;
        if(kind==="combo")axes.y=[valAxis(),g("y2","value",columns[secondary].name,undefined,numbers(rows.map(r=>r[secondary])))];
        if(panes.length>1)grid=panes.map((_,i)=>({left:i%2?"55%":"7%",width:"38%",top:6+Math.floor(i/2)*(85/Math.ceil(panes.length/2))+"%",height:64/Math.ceil(panes.length/2)+"%",containLabel:true}));
        const stacked=kind==="stacked"||style.variant==="stack"||style.variant==="percent";
        const percent=style.variant==="percent";
        const grouped=new Map<string,{r:Row;i:number}>();
        rows.forEach((r,i)=>{
          const key=JSON.stringify([facet<0?"":str(r[facet]),legend<0?"":str(r[legend]),labelOf(r)]);
          if(grouped.has(key))throw new Error("These fields return more than one row per category and series. Choose an aggregation or map a distinguishing field.");
          grouped.set(key,{r,i});
        });
        const totals=new Map<string,number>();
        if(percent)for(const r of rows){const key=JSON.stringify([facet<0?"":str(r[facet]),labelOf(r)]);totals.set(key,(totals.get(key)??0)+valueColumns.reduce((sum,j)=>sum+(numericCell(r[j])??0),0));}
        const line=forecast||spark;
        for(const [paneIndex,pane] of panes.entries())for(const [groupIndex,group] of groups.entries())for(const [measureIndex,col] of valueColumns.entries()){
          const name=[pane,group,valueColumns.length>1||!group?columns[col].name:""].filter(Boolean).join(" / ");
          series.push({name,type:line?"line":"bar",xAxisIndex:paneIndex,yAxisIndex:paneIndex,
            stack:stacked?"values":undefined, smooth:style.variant==="smooth"?0.4:style.variant==="step"?false:line?0.35:false,step:style.variant==="step"?"middle":undefined,
            symbol:style.marker??"circle",symbolSize:style.markerSize??6,showSymbol:!spark&&cats.length<=32,
            barWidth:style.width,barMaxWidth:46,barCategoryGap:style.gap===undefined?undefined:style.gap+"%",areaStyle:kind==="area"?{opacity:style.opacity??.18}:undefined,
            itemStyle:!line&&!stacked?{borderRadius:horizontal?[3,6,6,3]:[6,6,3,3]}:undefined,
            lineStyle:{width:style.width??2.2,type:style.lineStyle??"solid"},label:dataLabel,labelLayout:{hideOverlap:true},
            data:cats.map(label=>{
              const item=grouped.get(JSON.stringify([pane,group,label]));if(!item)return null;
              const n=numericCell(item.r[col]),denominator=totals.get(JSON.stringify([pane,label]));
              const v=percent&&n!==null?denominator?100*n/denominator:null:n;
              const base=colored(item.r,item.i,col);
              return {...base,value:v,itemStyle:{color:valueColor(v,label,groups.length*measureIndex+groupIndex,numericCell(item.r[target]))}};
            })});
        }
        if(kind==="combo")series.push({name:columns[secondary].name,type:"line",yAxisIndex:1,lineStyle:{width:2},data:cats.map(label=>{
          const item=grouped.get(JSON.stringify(["","",label]));return item?{value:numericCell(item.r[secondary]),rowIndex:item.i}:null;
        })});
        if(!horizontal&&panes.length===1&&groups.length===1&&valueColumns.length===1&&series[0]){
          const ys=labels.map(label=>numericCell(grouped.get(JSON.stringify(["","",label]))?.r[value]));
          const overlays=config.overlays.filter(o=>o.kind!=="forecast");
          const over=planOverlays(overlays,ys,numericCell(rows[0]?.[target]),cats);
          Object.assign(series[0],{markLine:{silent:true,symbol:"none",data:over.line,label:{position:"insideEndTop",color:text,backgroundColor:chartStyle.surface,padding:[2,4]}},markArea:{silent:true,data:over.area},markPoint:{data:over.points}});
          series.push(...over.series);
          if(projection?.labels&&projection.future){
            const pad=labels.map(()=>null);
            series.push({name:projection.label,type:"line",symbol:"none",lineStyle:{type:"dashed"},data:[...pad.slice(1),ys.at(-1),...projection.future]});
            if(projection.bands){
              const lower=projection.future.map((v,i)=>v-projection.bands![i]);
              series.push({name:"Lower prediction bound",type:"line",showSymbol:false,lineStyle:{type:"dotted",color:colors[1]},data:[...pad,...lower]},
                {name:"Upper prediction bound",type:"line",showSymbol:false,lineStyle:{type:"dotted",color:colors[1]},data:[...pad,...projection.future.map((v,i)=>v+projection.bands![i])]});
            }
          }
        }
        if(!spark&&panes.length===1&&cats.length>8)zoom=[{type:"inside",[horizontal?"yAxisIndex":"xAxisIndex"]:0},{type:"slider",[horizontal?"yAxisIndex":"xAxisIndex"]:0,[horizontal?"right":"bottom"]:12}];
      }
  }
  if(zoom?.some(o=>o.type==="slider")&&!horizontal)baseGrid.bottom+=25;
  const tooltip={...chartTooltip(chartStyle),trigger:"item",
    formatter:(p:{name?:string;seriesName?:string;data?:{rowIndex?:number};value?:unknown})=>{
      const row=p.data?.rowIndex===undefined?undefined:rows[p.data.rowIndex];
      const title=safe(style.tooltipTitle||p.name||p.seriesName||"Value");
      if(!row){
        const v=typeof p.value==="number"?fmt(p.value):Array.isArray(p.value)?p.value.map(x=>typeof x==="number"?fmt(x):String(x)).join(", "):String(p.value??"");
        return title+(v?"\n"+safe(v):"");
      }
      return [title,...columns.map((c,i)=>safe(c.name)+": "+safe(numericCell(row[i])!==null&&/INT|DOUBLE|FLOAT|DECIMAL/.test(c.type)?fmt(Number(row[i])):str(row[i])))].join("\n");
    }};
  return {...chartChrome(chartStyle),backgroundColor:style.background,color:[...colors],tooltip,legend:legends,textStyle:{color:text,fontFamily:!style.font||style.font==="inherit"?chartFont():style.font,fontWeight:style.weight,fontSize:style.size??12},grid:grid??baseGrid,
    xAxis:axes.x,yAxis:axes.y,series,radar,visualMap,dataZoom:zoom,brush} as EChartsOption;
}
