import assert from "node:assert/strict";
import {route} from "./module9-core.mjs";

export async function verifyVizSources(page,base,commit){
  const field=name=>page.getByLabel(name,{exact:true}),button=name=>page.getByRole("button",{name,exact:true});
  async function upload(name,csv){
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name,mimeType:"text/csv",buffer:Buffer.from(csv)});
    await commit();
  }
  await upload("catalog.csv","product,category,brand\nA,Tools,West\nB,Hardware,East\n");
  await upload("facts.csv","product,amount\nA,3\nA,4\nB,8\n");
  await page.goto(base+"/workspace/data-model");
  await field("Left table").selectOption({label:"facts.csv"});
  await field("Right table").selectOption({label:"catalog.csv"});
  await field("Left keys (one per line)").fill("product");
  await field("Right keys (one per line)").fill("product");
  await button("Inspect relationship").click();await button("Confirm relationship").click();await button("Remove relationship").waitFor();
  await page.goto(base+"/workspace/analytics");
  await button("Explore").click();await button("Related tables").click();
  await page.getByText("Create a calculated measure").click();
  await field("Calculated measure name").fill("Total amount");
  await field("Calculated measure expression").fill("SUM(amount)");
  await button("Save calculated measure").click();
  await page.getByText("Total amount",{exact:true}).first().waitFor({state:"attached"});
  await page.goto(base+route);
  await button("Start blank chart").click();
  await field("Category / X-axis").selectOption({label:"catalog.csv · category"});
  await field("Values / Y-axis").selectOption({label:"Calculated measure · Total amount"});
  const canvas=page.getByRole("region",{name:"Chart canvas",exact:true});
  await canvas.getByText(/Validated fact-to-dimension grouping/).waitFor();
  await button("Chart data").click();
  const tools=canvas.getByRole("row").filter({has:page.getByRole("cell",{name:"Tools",exact:true})});
  await tools.waitFor();
  assert.equal(Number(await tools.locator("td").nth(1).innerText()),7);
  await page.goto(base+"/workspace/sql-editor");
  await field("SQL query").fill("SELECT product, SUM(amount) AS total FROM dataset GROUP BY product ORDER BY product");
  await field("Query name").fill("Product totals");
  await button("Save query").click();await page.getByText("Query saved locally.",{exact:true}).waitFor();
  await page.goto(base+route);
  await field("Chart source").selectOption({label:"SQL · Product totals"});
  await field("Category / X-axis").selectOption({label:"product"});
  await field("Values / Y-axis").selectOption({label:"total"});
  await canvas.getByText(/Uses returned rows as-is/).waitFor();
  await button("Chart data").click();
  {const [key,total]=await canvas.locator("tbody tr").first().locator("td").allTextContents();assert.deepEqual([key,Number(total)],["A",7]);}

  await page.goto(base+"/workspace/analytics");
  await button("Explore").click();await button("Advanced techniques").click();
  const pane=page.getByRole("region",{name:"Advanced analytical techniques",exact:true});
  await pane.getByLabel("Technique",{exact:true}).selectOption("Ranking");
  await pane.getByLabel("Group",{exact:true}).selectOption("product");
  await pane.getByLabel("Measure",{exact:true}).selectOption("amount");
  await pane.getByLabel("Technique configuration name",{exact:true}).fill("Ranking fixture");
  await button("Save technique configuration").click();
  await pane.getByText("Technique configuration saved.",{exact:true}).waitFor();
  await page.goto(base+route);
  await field("Chart source").selectOption({label:"Analysis · Ranking fixture"});
  await field("Category / X-axis").selectOption({index:1});
  await field("Values / Y-axis").selectOption({index:1});
  await canvas.getByText(/analytical source retains/).waitFor();
  await button("Chart data").click();
  const bRank=canvas.getByRole("row").filter({has:page.getByRole("cell",{name:"B",exact:true})});
  await bRank.waitFor();
  assert.equal(Number(await bRank.locator("td").nth(1).innerText()),8);
  console.log("Related fact measures, typed saved SQL rows and saved analytical technique results passed");
}
