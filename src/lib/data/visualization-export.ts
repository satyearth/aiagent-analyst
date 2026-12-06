import { createChart } from "./chart-renderer";
import { download } from "./download";
import { resultCsv } from "./export";
import { visualizationOption } from "./visualization-option";
import type { Visualization } from "./visualization-config";
import type { VizResult } from "./visualization-query";
import type { EChartsOption } from "echarts";
import { chartFont, paperChart, type ChartTheme } from "./chart-theme";

export interface VizExportOptions { format:"png"|"jpeg"|"svg"|"pdf"|"csv"|"json";width:number;height:number;ratio:number;title:boolean;legend:boolean;background:string;name:string }
const stem=(value:string)=>value.trim().replace(/[^\p{L}\p{N} ._-]+/gu,"_").slice(0,90)||"visualization";
export async function visualizationBlob(config:Visualization,data:VizResult|undefined,settings:VizExportOptions,previewTheme:ChartTheme){
  const {format,width,height,ratio}=settings;
  if(format==="json")return new Blob([JSON.stringify(config,null,2)],{type:"application/json"});
  if(!data?.result.rows.length)throw new Error("Render the visualization before exporting.");
  if(format==="csv")return resultCsv(data.result);
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<320||height<200||width>4000||height>4000||!Number.isFinite(ratio)||ratio<1||ratio>3||width*height*ratio*ratio>24_000_000)
    throw new Error("Choose 320–4,000 px width, 200–4,000 px height and up to 24 megapixels after scaling.");
  const element=document.createElement("div");
  element.style.cssText="position:fixed;left:-10000px;top:0;pointer-events:none;";
  document.body.append(element);
  const renderer=format==="svg"?"svg":"canvas";
  let release:()=>void=()=>{};
  try{
    const chart=await createChart(element,renderer,width,height);
    release=()=>chart.dispose();
    const bg=settings.background||config.style.background||(format==="jpeg"||format==="pdf"?"#ffffff":undefined);
    const theme=bg?.toLowerCase()==="#ffffff"?paperChart:previewTheme;
    const text=config.style.text??theme.text;
    const style={...config.style,background:bg,text,legend:settings.legend&&config.style.legend};
    const option=config.kind==="table"?tableOption(data,text,width,height,bg):visualizationOption(data,{...config,style},theme);
    const title=settings.title?{text:config.title,subtext:config.subtitle,left:style.align??"left",top:9,textStyle:{color:text,fontFamily:chartFont(),fontSize:16,fontWeight:650},subtextStyle:{color:theme.muted,fontFamily:chartFont(),fontSize:11}}:undefined;
    if(title&&!Array.isArray(option.grid)&&option.grid)option.grid={...option.grid,top:Number(option.grid.top??40)+30};
    if(title&&Array.isArray(option.grid))option.grid=option.grid.map(grid=>({...grid,top:"12%"}));
    chart.setOption({...option,title,animation:false});
    if(format==="svg")return new Blob([chart.renderToSVGString({useViewBox:true})],{type:"image/svg+xml"});
    const canvas=chart.renderToCanvas({pixelRatio:ratio,backgroundColor:bg});
    if(format==="pdf"){
      const {jsPDF}=await import("jspdf");
      const pdf=new jsPDF({orientation:width>=height?"landscape":"portrait",unit:"px",format:[width,height],hotfixes:["px_scaling"]});
      pdf.addImage(canvas.toDataURL("image/png"),"PNG",0,0,width,height);
      return pdf.output("blob");
    }
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("The browser could not encode this chart.")),format==="jpeg"?"image/jpeg":"image/png",.93));
  }finally{release();element.remove();}
}
function tableOption(data:VizResult,ink:string,width:number,height:number,backgroundColor?:string):EChartsOption{
  const cols=data.result.columns.slice(0,8),rows=[cols,...data.result.rows.slice(0,Math.min(25,Math.floor((height-90)/24)))];
  const cellWidth=Math.floor((width-36)/cols.length),chars=Math.max(5,Math.floor(cellWidth/7));
  return {backgroundColor,graphic:rows.flatMap((row,i)=>row.slice(0,cols.length).map((v,j)=>({type:"text" as const,x:18+j*cellWidth,y:70+24*i,
    style:{text:(v??"Missing").length>chars?(v??"Missing").slice(0,chars-1)+"…":v??"Missing",fontFamily:chartFont(),fontSize:12,fontWeight:i===0?"bold":"normal",fill:ink}})))};
}
export async function downloadVisualization(config:Visualization,data:VizResult|undefined,settings:VizExportOptions,theme:ChartTheme){
  download(await visualizationBlob(config,data,settings,theme),stem(settings.name)+"."+settings.format);
}
