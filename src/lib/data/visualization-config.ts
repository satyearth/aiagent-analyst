import { z } from "zod";
import { numeric, temporal } from "./analytics";
import type { Dataset } from "./catalog";

export const chartKinds = ["bar","column","line","area","pie","donut","scatter","bubble","histogram","heatmap","treemap","funnel","waterfall","box","radar","gauge","sankey","kpi","stacked","combo","candlestick","pareto","bullet","table"] as const;
export type ChartKind = typeof chartKinds[number];
export const zones = ["category","value","secondary","series","x","y","size","target","source","destination","open","high","low","close","facet","detail","tooltip"] as const;
export type Zone = typeof zones[number];
export const zoneLabels: Record<Zone,string> = {category:"Category / X-axis",value:"Values / Y-axis",secondary:"Secondary Y-axis",series:"Legend / Series",x:"X-axis",y:"Y-axis",size:"Size",target:"Target value",source:"Source",destination:"Target",open:"Open",high:"High",low:"Low",close:"Close",facet:"Small multiples",detail:"Hierarchy / Detail",tooltip:"Tooltip"};
const cartesian = ["category","value","series","detail","facet","tooltip"] as const;
interface ChartSpec {label:string; required:readonly Zone[]; zones:readonly Zone[]; family:"Compare"|"Trend"|"Composition"|"Distribution"|"Flow"|"Scorecard"|"Data"}
export const charts: Record<ChartKind,ChartSpec> = {
  bar:{label:"Bar",required:["category","value"],zones:cartesian,family:"Compare"},
  column:{label:"Column",required:["category","value"],zones:cartesian,family:"Compare"},
  line:{label:"Line",required:["category","value"],zones:cartesian,family:"Trend"},
  area:{label:"Area",required:["category","value"],zones:cartesian,family:"Trend"},
  pie:{label:"Pie",required:["category","value"],zones:["category","value","tooltip"],family:"Composition"},
  donut:{label:"Donut",required:["category","value"],zones:["category","value","tooltip"],family:"Composition"},
  scatter:{label:"Scatter",required:["x","y"],zones:["x","y","series","tooltip"],family:"Distribution"},
  bubble:{label:"Bubble",required:["x","y","size"],zones:["x","y","size","series","tooltip"],family:"Distribution"},
  histogram:{label:"Histogram",required:["value"],zones:["value"],family:"Distribution"},
  heatmap:{label:"Heatmap",required:["category","detail","value"],zones:["category","detail","value"],family:"Distribution"},
  treemap:{label:"Treemap",required:["category","value"],zones:["category","detail","value"],family:"Composition"},
  funnel:{label:"Funnel",required:["category","value"],zones:["category","value"],family:"Flow"},
  waterfall:{label:"Waterfall",required:["category","value"],zones:["category","value"],family:"Trend"},
  box:{label:"Box plot",required:["value"],zones:["category","value"],family:"Distribution"},
  radar:{label:"Radar",required:["category","value"],zones:["category","value","series"],family:"Compare"},
  gauge:{label:"Gauge",required:["value"],zones:["value","target"],family:"Scorecard"},
  sankey:{label:"Sankey",required:["source","destination","value"],zones:["source","destination","value"],family:"Flow"},
  kpi:{label:"KPI",required:["value"],zones:["value","target"],family:"Scorecard"},
  stacked:{label:"Stacked bar",required:["category","value","series"],zones:cartesian,family:"Composition"},
  combo:{label:"Combination",required:["category","value","secondary"],zones:["category","value","secondary","tooltip"],family:"Trend"},
  candlestick:{label:"Candlestick",required:["category","open","high","low","close"],zones:["category","open","high","low","close"],family:"Trend"},
  pareto:{label:"Pareto",required:["category","value"],zones:["category","value"],family:"Composition"},
  bullet:{label:"Bullet",required:["value","target"],zones:["category","value","target"],family:"Scorecard"},
  table:{label:"Data table",required:["category"],zones:["category","value","detail"],family:"Data"},
};

export const aggregation = ["none","sum","count","distinct","avg","min","max","median","stddev","variance","percentile","weighted"] as const;
export type Aggregation = typeof aggregation[number];
export const aggregations: Record<Aggregation,string> = {none:"Rows as-is",sum:"Sum",count:"Count non-null",distinct:"Distinct count",avg:"Average",min:"Minimum",max:"Maximum",median:"Median",stddev:"Sample standard deviation",variance:"Sample variance",percentile:"Percentile",weighted:"Weighted average"};
export const colorSchema = z.string().regex(/^#[\da-f]{6}$/i);
const short = z.string().max(300);
const id = z.string().min(1).max(300);
const color = colorSchema;
export const bindingSchema = z.strictObject({
  field:id, datasetId:id.optional(), measureId:id.optional(), alias:short.optional(), agg:z.enum(aggregation),
  weight:id.optional(), percentile:z.number().min(0).max(100).optional(), expression:z.string().max(500).optional(),
  period:z.enum(["day","week","month","quarter","year","fiscal-quarter","fiscal-year"]).optional(),
  bin:z.number().positive().max(1e12).optional(),
});
export type Binding = z.infer<typeof bindingSchema>;
export const predicateSchema = z.strictObject({id,field:id,datasetId:id.optional(),op:z.enum(["equals","in","contains","min","max","between","missing","present","recent"]),value:short,until:short.optional(),enabled:z.boolean(),group:z.number().int().min(0).max(4)});
export type VizFilter = z.infer<typeof predicateSchema>;

export const themes = {
  Professional:["#5048c6","#168080","#d27737","#ac498a","#356abd","#728931"],
  Corporate:["#26527f","#16775d","#b9771f","#536d95","#7b5784","#676f7c"],
  Minimal:["#293649","#6a7e95","#a87e5a","#6d8790","#8d8398","#47566a"],
  Dark:["#a79cff","#59d4c3","#ffae69","#ec91c4","#75bbff","#bddb75"],
  Light:["#3b6caa","#947846","#457b72","#854f85","#6d8249","#a64c48"],
  Pastel:["#8775c4","#45998b","#c5825e","#b6678e","#648eb8","#858e50"],
  Vibrant:["#4d39d9","#00856e","#c75b00","#c2297a","#0578b8","#678200"],
  Monochrome:["#253956","#456185","#6684a9","#88a1be","#a4b9cf","#c4d1df"],
  "High Contrast":["#070707","#864000","#003db5","#b30052","#007368","#593694"],
  "Colorblind-friendly":["#0072b2","#d55e00","#009e73","#cc79a7","#e69f00","#56b4e9"],
} as const;

export const themeSchema=z.strictObject({id,name:short,colors:z.array(color).min(2).max(12),background:color.optional(),text:color.optional()});
export type VizTheme=z.infer<typeof themeSchema>;

const axis=z.strictObject({title:short.optional(),show:z.boolean().optional(),min:z.number().optional(),max:z.number().optional(),log:z.boolean().optional(),interval:z.number().positive().optional(),rotation:z.number().min(-90).max(90).optional(),inverse:z.boolean().optional(),grid:z.boolean().optional(),gridColor:color.optional(),gridStyle:z.enum(["solid","dashed","dotted"]).optional()});
export const styleSchema=z.strictObject({
  theme:short, colors:z.array(color).max(12).optional(), text:color.optional(), background:color.optional(), border:color.optional(),
  borderWidth:z.number().int().min(0).max(8).optional(), radius:z.number().int().min(0).max(32).optional(),
  padding:z.number().int().min(0).max(60).optional(), margin:z.number().int().min(0).max(60).optional(), shadow:z.boolean().optional(),
  opacity:z.number().min(.1).max(1).optional(), font:z.enum(["inherit","sans-serif","serif","monospace"]).optional(),
  size:z.number().int().min(9).max(30).optional(), weight:z.enum(["normal","bold"]).optional(), align:z.enum(["left","center","right"]).optional(),wrap:z.boolean().optional(),
  labels:z.boolean(), labelKind:z.enum(["value","percent","category"]).optional(),labelPosition:z.enum(["inside","outside","top","bottom"]).optional(),
  labelSize:z.number().int().min(8).max(24).optional(),labelColor:color.optional(),legend:z.boolean(),legendPosition:z.enum(["top","bottom","left","right"]).optional(),
  legendSize:z.number().int().min(8).max(24).optional(),legendColor:color.optional(),legendOrientation:z.enum(["horizontal","vertical"]).optional(),
  format:z.enum(["integer","decimal","currency","percentage","scientific","compact"]).optional(),digits:z.number().int().min(0).max(8).optional(),
  currency:z.string().regex(/^[A-Z]{3}$/).optional(), locale:z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/).optional(),prefix:z.string().max(24).optional(),suffix:z.string().max(24).optional(),
  tooltipTitle:short.optional(), x:axis.optional(), y:axis.optional(), y2:axis.optional(),
  variant:z.enum(["default","grouped","stack","percent","smooth","step","diverging","sparkline"]).optional(),
  width:z.number().min(1).max(80).optional(), lineStyle:z.enum(["solid","dashed","dotted"]).optional(), gap:z.number().min(0).max(100).optional(), marker:z.enum(["circle","rect","diamond","triangle"]).optional(),
  markerSize:z.number().min(1).max(60).optional(), maxBubble:z.number().min(6).max(100).optional(), inner:z.number().min(0).max(85).optional(),
  bins:z.number().int().min(3).max(60).optional(), min:z.number().optional(), max:z.number().optional(), low:color.optional(),high:color.optional(),
  thresholds:z.array(z.number()).max(5).optional(), total:z.boolean().optional(), whiskers:z.enum(["iqr","range"]).optional(),gradient:z.boolean().optional(),
  dateFormat:z.enum(["iso","month","year"]).optional(),
});
export type VizStyle=z.infer<typeof styleSchema>;
const rule=z.strictObject({id,op:z.enum(["greater","less","equal","between","above-target","below-target","positive","negative","top","bottom","category","gradient","band"]),value:short,to:short.optional(),color});
export type VizRule=z.infer<typeof rule>;
const overlay=z.strictObject({id,kind:z.enum(["average","median","min","max","target","constant","percentile","trend","moving","regression","forecast","band","highlight","note","event","peak","trough"]),value:z.number().optional(),end:z.number().optional(),label:short.optional(),category:short.optional(),color:color.optional()});
export type VizOverlay=z.infer<typeof overlay>;
export const visualizationSchema=z.strictObject({
  version:z.literal(1), title:short, subtitle:short, description:z.string().max(1600),
  source:z.strictObject({datasetId:id,version:short,queryId:id.optional(),analysisId:id.optional()}),
  kind:z.enum(chartKinds), bindings:z.partialRecord(z.enum(zones),z.array(bindingSchema).max(8)),
  style:styleSchema, filters:z.array(predicateSchema).max(24),rules:z.array(rule).max(24),overlays:z.array(overlay).max(24),
  options:z.strictObject({limit:z.number().int().min(1).max(1000),sort:z.enum(["category","ascending","descending","query","manual"]),order:z.array(short).max(100).optional(),
    calculation:z.enum(["none","percent","running","moving","rank"]),window:z.number().int().min(2).max(60),
    fiscalMonth:z.number().int().min(1).max(12),missing:z.enum(["keep","drop","zero"]),other:z.boolean()}),
  dependencies:z.array(z.strictObject({id,version:short})).max(64).optional(),
});
export type Visualization=z.infer<typeof visualizationSchema>;
export const visualizationPinSchema=z.strictObject({version:z.literal(1),config:visualizationSchema,filters:z.array(predicateSchema).max(24),projectId:id,linkedId:id.optional()});
export type VisualizationPin=z.infer<typeof visualizationPinSchema>;
export const savedVizSchema=z.strictObject({id,created:z.number(),changed:z.number(),favorite:z.boolean(),tags:z.array(short).max(20),folder:short,template:z.boolean().optional(),config:visualizationSchema,history:z.array(z.strictObject({at:z.number(),config:visualizationSchema})).max(12)});
export type SavedViz=z.infer<typeof savedVizSchema>;
export const layoutSchema=z.strictObject({left:z.number().int().min(170).max(360),right:z.number().int().min(220).max(400),showLeft:z.boolean(),showRight:z.boolean(),view:z.enum(["grid","list"])});
export type VizLayout=z.infer<typeof layoutSchema>;
export const librarySchema=z.strictObject({items:z.array(savedVizSchema).max(100),themes:z.array(themeSchema).max(30),draft:visualizationSchema.optional(),draftId:id.optional(),layout:layoutSchema,filters:z.array(predicateSchema).max(24)});
export type VizLibrary=z.infer<typeof librarySchema>;
export const emptyVizLibrary:VizLibrary={items:[],themes:[],layout:{left:202,right:275,showLeft:true,showRight:true,view:"grid"},filters:[]};
export const versionOf=(data:Dataset)=>data.storageKey??data.id;
export const valueZones:ReadonlySet<Zone>=new Set(["value","secondary","x","y","size","target","open","high","low","close"]);
export function zoneLimit(kind:ChartKind,zone:Zone){
  if(zone==="category"||zone==="tooltip"||zone==="detail"&&kind!=="heatmap"&&kind!=="treemap")return 8;
  return zone==="value"&&["bar","column","line","area","stacked","combo","radar","table"].includes(kind)?8:1;
}

export function newVisualization(data:Dataset,kind:ChartKind,bindings:Visualization["bindings"]={}):Visualization{
  return {version:1,title:"Untitled visualization",subtitle:"",description:"",source:{datasetId:data.id,version:versionOf(data)},kind,bindings,
    style:{theme:"Professional",labels:false,legend:true},filters:[],rules:[],overlays:[],options:{limit:kind==="scatter"||kind==="bubble"?1000:40,sort:"category",calculation:"none",window:3,fiscalMonth:1,missing:"keep",other:false}};
}
export interface Suggestion { kind:ChartKind; label:string; reason:string; bindings:Visualization["bindings"] }
export function recommendVisualizations(data:Dataset,purpose="automatic"):Suggestion[]{
  const counts=new Map(data.cachedProfile?.columns.map(c=>[c.name,c.unique])??[]);
  const date=data.columns.find(c=>temporal(c.type)), numbers=data.columns.filter(c=>numeric(c.type));
  const groups=data.columns.filter(c=>!numeric(c.type)&&!temporal(c.type)).sort((a,b)=>(counts.get(a.name)??100)-(counts.get(b.name)??100));
  const [group]=groups,[measure,second]=numbers;
  const bind=(field:string,agg:Aggregation="none"):Binding=>({field,agg});
  const groupValue=group&&measure?{category:[bind(group.name)],value:[bind(measure.name,"avg")]}:undefined;
  const list:Suggestion[]=[];
  function add(kind:ChartKind,label:string,reason:string,bindings:Visualization["bindings"]){list.push({kind,label,reason,bindings});}
  if(groupValue)add("bar","Compare groups","Average of a numeric field by category.",groupValue);
  if(date&&measure)add("line","Trend over time","Monthly average for a numeric field.",{category:[{...bind(date.name),period:"month"}],value:[bind(measure.name,"avg")]});
  if(measure)add("histogram","Value distribution","See the frequency of numeric values across bins.",{value:[bind(measure.name)]});
  if(measure&&second)add("scatter","Numeric relationship","Inspect paired values. Correlation alone does not establish causation.",{x:[bind(measure.name)],y:[bind(second.name)]});
  if(group)add("column","Category frequency","Count non-null occurrences of each category.",{category:[bind(group.name)],value:[bind(group.name,"count")]});
  if(measure)add("kpi","Single statistic","Show the mean of a numeric field.",{value:[bind(measure.name,"avg")]});
  if(data.columns.length)add("table","Inspect records","Preview actual values with their field names.",{category:data.columns.slice(0,6).map(c=>bind(c.name))});
  return purpose==="automatic"?list:[...list].sort((a,b)=>Number(charts[b.kind].family===purpose)-Number(charts[a.kind].family===purpose));
}
