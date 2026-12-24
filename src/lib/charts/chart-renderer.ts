import type { ECharts, EChartsOption } from "echarts";

export async function createChart(element:HTMLElement,renderer:"svg"|"canvas"="svg",width?:number,height?:number,signal?:AbortSignal,kind?:string){
  if(kind==="map") await import("./geography");
  const echarts=await import("@/lib/charts/runtime");
  signal?.throwIfAborted();
  return echarts.init(element,undefined,{renderer,width,height});
}

export function observeChart(element:HTMLElement,chart:ECharts,draw:()=>EChartsOption){
  const render=()=>chart.setOption(draw(),true);
  render();
  const observer=new ResizeObserver(()=>{
    if (element.clientWidth && element.clientHeight &&
        (chart.getWidth() !== element.clientWidth || chart.getHeight() !== element.clientHeight)) chart.resize();
  });
  observer.observe(element);
  const theme=new MutationObserver(render), workspace=element.closest(".ws");
  if(workspace)theme.observe(workspace,{attributes:true,attributeFilter:["data-dark"]});
  return ()=>{observer.disconnect();theme.disconnect();chart.dispose();};
}
