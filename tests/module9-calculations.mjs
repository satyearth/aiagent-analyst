import assert from "node:assert/strict";
import {importVizFixture} from "./module9-core.mjs";
import {baseChart,importVizConfig,sourceOf} from "./module9-charts.mjs";

export async function verifyVizCalculations(page,base,commit){
  await importVizFixture(page,base,commit);
  const source=await sourceOf(page),canvas=page.getByRole("region",{name:"Chart canvas",exact:true});
  const button=name=>page.getByRole("button",{name,exact:true});
  await button("Chart data").click();
  for(const [agg,value] of [["sum",16],["count",2],["distinct",2],["avg",8],["min",4],["max",12],["median",8],["variance",32],["stddev",Math.sqrt(32)],["percentile",6],["weighted",172/21]]){
    const chart=baseChart(source,"column",{category:[{field:"region",agg:"none"}],value:[{field:"amount",agg,percentile:25,weight:"target"}]});
    chart.title="Aggregation · "+agg;
    await importVizConfig(page,chart);
    const table=canvas.locator("tbody tr").first().locator("td"),error=canvas.getByRole("alert");
    await canvas.getByRole("heading",{name:chart.title,exact:true}).waitFor();
    await table.first().or(error).first().waitFor();
    if(await error.isVisible())throw new Error(await error.innerText());
    const [group,observed]=await table.allTextContents();
    assert.equal(group,"East");
    assert.ok(Math.abs(Number(observed)-value)<1e-9,agg+" expected "+value+" received "+observed);
  }
  const top=baseChart(source,"bar",{category:[{field:"region",agg:"none"}],value:[{field:"amount",agg:"sum"}]});
  top.title="Top group and remainder";top.options={...top.options,limit:1,sort:"descending",other:true};
  await importVizConfig(page,top);
  const other=canvas.getByRole("row").filter({has:page.getByRole("cell",{name:"Other categories",exact:true})});
  await other.waitFor();
  assert.equal(Number(await other.locator("td").nth(1).innerText()),24);
  const monthly="period,value\n"+Array.from({length:40},(_,i)=>new Date(Date.UTC(2022,i,1)).toISOString().slice(0,10)+","+(11+i*2)).join("\n")+"\n";
  await importVizFixture(page,base,commit,"timeline.csv",monthly);
  const timeline=baseChart(await sourceOf(page),"line",{category:[{field:"period",agg:"none",period:"month"}],value:[{field:"value",agg:"avg"}]});
  timeline.title="Forecast fixture";timeline.overlays=[{id:"projected",kind:"forecast",value:3}];
  await importVizConfig(page,timeline);
  await canvas.getByText("Forecast includes an approximate 95% prediction interval.",{exact:true}).waitFor();
  await canvas.getByRole("img",{name:/Line visualization/}).locator("svg").first().waitFor();
  await importVizConfig(page,{...timeline,title:"Downsampled fixture",overlays:[],options:{...timeline.options,limit:10}});
  await canvas.getByText(/timeline was reduced to evenly spaced periods/).waitFor();
  await button("Chart data").click();
  const days=await canvas.locator("tbody tr td:first-of-type").allTextContents();
  assert.equal(days.length,10);assert.equal(days[0],"2022-01-01");assert.equal(days.at(-1),"2025-04-01");
  console.log("Eleven aggregate calculations, exact Other totals, chronological sampling and forecast intervals passed");
}
