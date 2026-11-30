import assert from "node:assert/strict";

export async function verifyModule7Model(page,base,commit){
  const label=name=>page.getByLabel(name,{exact:true});
  const button=name=>page.getByRole("button",{name,exact:true});
  async function upload(name, csv){
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name,mimeType:"text/csv",buffer:Buffer.from(csv)});
    await commit();
  }
  await upload("catalog.csv","product,category,brand\nA,Tools,West\nB,Hardware,East\n");
  await upload("facts.csv","product,amount\nA,3\nA,4\nB,8\n");
  await page.goto(base+"/workspace/data-model");
  await label("Left table").selectOption({label:"facts.csv"});
  await label("Right table").selectOption({label:"catalog.csv"});
  await label("Left keys (one per line)").fill("product");
  await label("Right keys (one per line)").fill("product");
  await button("Inspect relationship").click();
  await button("Confirm relationship").click();
  await button("Remove relationship").waitFor();
  await page.goto(base+"/workspace/analytics");
  await button("Explore").click();await button("Related tables").click();
  await page.getByText("Create a calculated measure").click();
  await label("Calculated measure name").fill("Total amount");
  await label("Calculated measure expression").fill("SUM(amount)");
  await button("Save calculated measure").click();
  await label("Dimension table").selectOption({label:"catalog.csv"});
  await label("Dimension grouping").selectOption("category");
  await label("Drill dimension field").selectOption("brand");
  await button("Run related analysis").click();
  const tools=page.getByRole("row").filter({has:page.getByRole("cell",{name:"Tools",exact:true})});
  await tools.waitFor();assert.equal(Number(await tools.locator("td").nth(1).innerText()),7);
  await label("Drill into group").selectOption("Tools");
  await button("Run related analysis").click();
  const west=page.getByRole("row").filter({has:page.getByRole("cell",{name:"West",exact:true})});
  await west.waitFor();assert.equal(Number(await west.locator("td").nth(1).innerText()),7);
  await label("Analysis name").fill("Related drill fixture");
  await button("Save analysis").click();
  await label("Saved analyses").locator("option").filter({hasText:"Related drill fixture"}).waitFor({state:"attached"});
  await page.reload();
  await label("Saved analyses").selectOption({label:"Related drill fixture"});
  await button("Drill up from Tools").waitFor();
  await button("Run related analysis").click();
  await west.waitFor();assert.equal(Number(await west.locator("td").nth(1).innerText()),7);
  await page.goto(base+"/workspace/data-model");
  await label("Left table").selectOption({label:"facts.csv"});
  await label("Right table").selectOption({label:"catalog.csv"});
  await label("Left keys (one per line)").fill("product");
  await label("Right keys (one per line)").fill("product");
  await button("Inspect relationship").click();await button("Confirm relationship").click();
  await button("Remove relationship").nth(1).waitFor();
  await page.goto(base+"/workspace/analytics");
  await button("Explore").click();await button("Related tables").click();
  await label("Dimension table").selectOption({label:"catalog.csv"});
  await button("Run related analysis").click();
  await page.getByRole("alert").filter({hasText:"ambiguous active paths"}).waitFor();
  console.log("Module 7 fact aggregation, validated drill, persisted measure and ambiguous relationship rejection passed");
}
