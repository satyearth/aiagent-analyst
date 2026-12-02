import type { ECharts, EChartsOption } from "echarts";

export async function createChart(element:HTMLElement,renderer:"svg"|"canvas"="svg",width?:number,height?:number,signal?:AbortSignal){
  const echarts=await import("echarts");
  signal?.throwIfAborted();
  return echarts.init(element,undefined,{renderer,width,height});
}

export function observeChart(element:HTMLElement,chart:ECharts,draw:()=>EChartsOption){
  const render=()=>chart.setOption(draw(),true);
  render();
  const observer=new ResizeObserver(()=>chart.resize());
  observer.observe(element);
  const theme=new MutationObserver(render), workspace=element.closest(".ws");
  if(workspace)theme.observe(workspace,{attributes:true,attributeFilter:["data-dark"]});
  return ()=>{observer.disconnect();theme.disconnect();chart.dispose();};
}
