import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";

export const route="/workspace/data-visualization";
export const fixture="region,product,amount,target,day,stage,source,destination,open,high,low,close,series\nEast,A,4,10,2026-01-01,Visit,Entry,Review,4,9,3,7,Online\nEast,B,12,11,2026-02-01,Consider,Review,Buy,7,12,6,9,Store\nWest,A,8,12,2026-03-01,Purchase,Entry,Buy,9,14,8,12,Online\nNorth,C,16,14,2026-04-01,Repeat,Buy,Repeat,12,17,11,16,Store\n";
export async function importVizFixture(page,base,commit,name="visualization-fixture.csv",contents=fixture){
  await page.goto(base+"/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({name,mimeType:"text/csv",buffer:Buffer.from(contents)});
  await commit();
  await page.goto(base+route);
  await page.getByRole("heading",{name:"Visualization Studio",exact:true}).waitFor();
}
export async function verifyVizCore(page,base,commit){
  await importVizFixture(page,base,commit);
  const button=name=>page.getByRole("button",{name,exact:true});
  const field=name=>page.getByLabel(name,{exact:true});
  const canvas=page.getByRole("region",{name:"Chart canvas",exact:true});
  const graph=canvas.getByRole("img",{name:/Bar visualization/}).locator("svg").first(),failure=canvas.getByRole("alert");
  await graph.or(failure).first().waitFor();
  if(await failure.isVisible())throw new Error(await failure.innerText());
  await button("Chart data").click();
  { const [region,amount]=await canvas.locator("tbody tr").first().locator("td").allTextContents();assert.deepEqual([region,Number(amount)],["East",8]); }
  await page.getByText("Chart filters · 0 active",{exact:true}).click();
  await button("Add chart filter").click();
  await field("Filter value").fill("East");
  await field("Enable Chart filters region").check();
  await canvas.getByText(/1 rows ·/).waitFor();
  { const [region,amount]=await canvas.locator("tbody tr").first().locator("td").allTextContents();assert.deepEqual([region,Number(amount)],["East",8]); }
  await button("Clear chart filters").click();
  await canvas.getByText(/3 rows ·/).waitFor();
  await field("Chart type").selectOption("line");
  await canvas.getByText(/3 rows ·/).waitFor();
  await button("Undo").click();
  assert.equal(await field("Chart type").inputValue(),"bar");
  await button("Redo").click();
  assert.equal(await field("Chart type").inputValue(),"line");
  await button("Format").click();
  await field("Chart title").fill("Regional average");
  await button("Save visualization").click();
  await page.getByText("Draft saved locally.",{exact:true}).waitFor();
  await page.reload();
  await canvas.getByRole("heading",{name:"Regional average",exact:true}).waitFor();
  assert.equal(await field("Chart type").inputValue(),"line");
  await button("Library").click();
  await page.getByRole("region",{name:"Visualization library"}).getByRole("button",{name:"Regional average",exact:true}).waitFor();
  await button("Library").click();

  if(process.env.MODULE9_SCREENSHOTS){
    await canvas.getByRole("img",{name:/Line visualization/}).locator("svg").first().waitFor();
    const folder=process.env.MODULE9_SCREENSHOTS;
    await mkdir(folder,{recursive:true});
    await page.screenshot({path:folder+"/studio-desktop.png",fullPage:true});
    await page.setViewportSize({width:390,height:844});
    await page.getByRole("button",{name:"Dark theme",exact:true}).click();
    await page.waitForFunction(()=>document.querySelector(".ws")?.getAttribute("data-dark")==="true");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:folder+"/studio-mobile-dark.png",fullPage:true});
  }
  await button("Underlying records").click();
  await canvas.getByText(/Underlying records · 4/).waitFor();
  await button("Library").click();
  await page.getByRole("region",{name:"Visualization library"}).getByRole("button",{name:"Regional average",exact:true}).click();
  await button("Optional fields").or(page.getByText("Optional fields")).first().click();
  await field("Hierarchy / Detail").selectOption({label:"product"});
  await button("Chart data").click();
  await canvas.getByRole("button",{name:"Select row 1",exact:true}).click();
  await button("Drill down").click();
  await canvas.getByText(/2 rows ·/).waitFor();
  await button("Drill up").click();
  await canvas.getByText(/3 rows ·/).waitFor();
  await field("Cross-filter saved chart").selectOption({label:"Regional average"});
  await canvas.getByRole("button",{name:"Select row 1",exact:true}).click();
  const peerPanel=page.getByRole("region",{name:"Linked chart preview",exact:true});
  await peerPanel.getByText("Filtered by region · 1 selected",{exact:true}).waitFor();
  await peerPanel.getByRole("img").locator("svg").first().waitFor();
  console.log("Visualization Studio auto preview, exact grouped values, filters, chart switching, undo/redo and save/reload passed");
}
