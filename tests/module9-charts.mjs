import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {importVizFixture,route} from "./module9-core.mjs";

export async function sourceOf(page){
  const id=await page.getByLabel("Current dataset",{exact:true}).inputValue();
  return page.evaluate(id=>new Promise((resolve,reject)=>{
    const open=indexedDB.open("cleanlytics-data");
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result,lookup=db.transaction("datasets").objectStore("datasets").get(id);
      lookup.onsuccess=()=>{resolve({datasetId:id,version:lookup.result.storageKey??id});db.close();};
      lookup.onerror=()=>{reject(lookup.error);db.close();};
    };
  }),id);
}
const b=(field,agg="none")=>[{field,agg}];
export const baseChart=(source,kind,bindings,style={})=>({
  version:1,title:"Chart fixture · "+kind,subtitle:"Deterministic source",description:"",
  source,kind,bindings,style:{theme:"Professional",labels:false,legend:true,...style},rules:[],filters:[],overlays:[],
  options:{limit:40,sort:kind==="funnel"?"descending":"category",calculation:"none",window:3,fiscalMonth:1,missing:"keep",other:false},
});
export async function importVizConfig(page,config){
  const open=page.getByRole("button",{name:"Library",exact:true});
  if(await open.getAttribute("aria-expanded")==="false")await open.click();
  await page.getByLabel("Import visualization configuration").setInputFiles({name:"chart.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(config))});
}
const grouped={category:b("region"),value:b("amount","sum")};
export async function verifyVizCharts(page,base,commit){
  await importVizFixture(page,base,commit);
  const source=await sourceOf(page);
  const canvas=page.getByRole("region",{name:"Chart canvas",exact:true});
  const field=name=>page.getByLabel(name,{exact:true});
  const button=name=>page.getByRole("button",{name,exact:true});
  await page.getByRole("button",{name:"Start blank chart",exact:true}).click();
  const fieldEntry=page.getByRole("list",{name:"Available fields"}).getByRole("button",{name:/region/i});
  await fieldEntry.dragTo(page.getByLabel("Category / X-axis drop zone",{exact:true}));
  await field("Values / Y-axis").selectOption({label:"amount"});
  await canvas.getByRole("img",{name:/Column visualization/}).locator("svg").first().waitFor();

  const fixtures=[
    ["bar","Bar",grouped],["column","Column",grouped],["line","Line",{category:b("day"),value:b("amount")}],
    ["area","Area",{category:b("day"),value:b("amount")}],
    ["pie","Pie",grouped],["donut","Donut",grouped],["scatter","Scatter",{x:b("amount"),y:b("target")}],
    ["bubble","Bubble",{x:b("amount"),y:b("target"),size:b("close")}],
    ["histogram","Histogram",{value:b("amount")}],
    ["heatmap","Heatmap",{...grouped,detail:b("product")}],
    ["treemap","Treemap",{...grouped,detail:b("product")}],
    ["funnel","Funnel",{category:b("stage"),value:b("amount")}],
    ["waterfall","Waterfall",{category:b("day"),value:b("amount")},{total:true}],
    ["box","Box plot",{category:b("region"),value:b("amount")}],
    ["radar","Radar",grouped],["gauge","Gauge",{value:b("amount","avg")}],
    ["sankey","Sankey",{source:b("source"),destination:b("destination"),value:b("amount","sum")}],
    ["kpi","KPI",{value:b("amount","avg"),target:b("target","avg")}],
    ["stacked","Stacked bar",{...grouped,series:b("series")}],
    ["combo","Combination",{...grouped,secondary:b("target","avg")}],
    ["candlestick","Candlestick",{category:b("day"),open:b("open"),high:b("high"),low:b("low"),close:b("close")}],
    ["pareto","Pareto",grouped],["bullet","Bullet",{...grouped,target:b("target","sum")}],
    ["table","Data table",{category:[...b("region"),...b("amount")]}],
  ];
  async function verify(config,label){
    await importVizConfig(page,config);
    const target=config.kind==="table"?canvas.locator("tbody td").first():canvas.getByRole("img",{name:new RegExp("^"+label+" visualization")}).locator("svg").first();
    const error=canvas.getByRole("alert").first();
    await target.or(error).first().waitFor();
    if(await error.isVisible())throw new Error(config.kind+": "+await error.innerText());
    await canvas.getByRole("heading",{name:config.title,exact:true}).waitFor();
  }
  for(const [kind,label,bindings,style] of fixtures)await verify(baseChart(source,kind,bindings,style),label);
  for(const [kind,label,variant,bindings] of [
    ["bar","Bar","grouped",{...grouped,series:b("series")}],
    ["bar","Bar","diverging",grouped],
    ["column","Column","stack",{...grouped,series:b("series")}],
    ["column","Column","percent",{...grouped,series:b("series")}],
    ["line","Line","smooth",{category:b("day"),value:b("amount"),series:b("series")}],
    ["line","Line","step",{category:b("day"),value:b("amount")}],
    ["line","Line","sparkline",{category:b("day"),value:b("amount")}],
    ["area","Area","stack",{category:b("day"),value:b("amount"),series:b("series")}],
    ["column","Column","default",{...grouped,facet:b("series")}],
  ])await verify({...baseChart(source,kind,bindings,{variant}),title:"Variant fixture · "+variant},label);
  const ruleChart=baseChart(source,"column",grouped,{theme:"Colorblind-friendly",labels:true});
  ruleChart.rules=[{id:"color-rule",op:"greater",value:"10",color:"#800080"}];
  ruleChart.overlays=[{id:"average",kind:"average",label:"Fixture average"},{id:"note",kind:"note",category:"North",label:"High result"}];
  await verify(ruleChart,"Column");
  await canvas.locator('[fill="#800080"],[fill="#800080ff"]').first().waitFor();

  const invalid={...baseChart(source,"column",grouped),arbitraryOption:{callback:"ignored"}};
  await importVizConfig(page,invalid);
  await page.getByText("The configuration contains unsupported or invalid settings.",{exact:true}).waitFor();
  await button("Library").click();
  await verify(baseChart(source,"column",grouped),"Column");
  await button("Export").click();
  for(const [format,header] of [["png","PNG"],["jpeg",""],["svg","<svg"],["pdf","%PDF"],["csv","region"],["json","{"]]){
    await field("Export format").selectOption(format);
    const download=page.waitForEvent("download");
    await button("Download visualization").click();
    const file=await download,bytes=await readFile(await file.path());
    assert.ok(bytes.length>50,format+" export");
    if(format==="jpeg")assert.equal(bytes.readUInt16BE(0),0xffd8);
    else assert.ok(bytes.subarray(0,256).toString().includes(header),format+" signature");
  }
  await button("Close export").click();
  await button("Save visualization").click();
  await canvas.getByRole("img",{name:/Column visualization/}).locator("svg").first().waitFor();
  await button("Add to Dashboard").click();
  await field("Dashboard name").fill("Studio integration");
  await button("Pin visualization").click();
  await page.getByText(/Added to dashboard/).waitFor();
  await page.goto(base+"/workspace/dashboard-builder");
  await page.getByRole("heading",{name:"Studio integration",exact:true}).waitFor();
  await page.getByRole("img",{name:/Column visualization/}).locator("svg").first().waitFor();
  await page.goto(base+route);
  await button("Add to Dashboard").click();
  await field("Link to saved visualization").check();
  await button("Pin visualization").click();
  await page.getByText(/Added to dashboard/).waitFor();
  await button("Format").click();
  await field("Chart title").fill("Linked edition");
  await button("Save visualization").click();
  await page.getByText("Draft saved locally.",{exact:true}).waitFor();
  await page.goto(base+"/workspace/dashboard-builder");
  await page.getByText("Linked edition",{exact:true}).waitFor();
  await page.goto(base+route);
  console.log("24 visualization types, nine variants, drag-and-drop, conditional colors, overlays, strict import, six exports and Dashboard Builder passed");
}
