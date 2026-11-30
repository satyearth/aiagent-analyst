import assert from "node:assert/strict";

export async function verifyAnalyticsCore(page,base,commit) {
  const label=name=>page.getByLabel(name,{exact:true});
  const button=name=>page.getByRole("button",{name,exact:true});
  const view=()=>page.locator("main section:visible").last();
  await page.goto(base+"/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({name:"module7-metrics.csv",mimeType:"text/csv",buffer:Buffer.from(
    "day,region,product,sales,weight\n2024-01-01,East,A,2,1\n2024-01-02,East,B,4,2\n2024-01-04,West,A,6,1\n2024-01-05,West,B,0,1\n"
  )});
  await commit();
  await page.goto(base+"/workspace/analytics");
  await page.locator(".ws-analytics-kpis strong").first().waitFor();
  await label("Weight field").selectOption("weight");
  await button("Calculate statistics").click();
  const weighted=page.getByRole("columnheader",{name:"Weighted average"});
  await weighted.waitFor();
  const headings = await view().locator("th").allTextContents();
  const values=await view().locator("tbody td").allTextContents();
  assert.equal(Number(values[headings.indexOf("Weighted average")]),3.2);
  assert.equal(Number(values[headings.indexOf("Range")]),6);
  await label("Analysis name").fill("Descriptive fixture");await button("Save analysis").click();
  await label("Saved analyses").locator("option").filter({hasText:"Descriptive fixture"}).waitFor({state:"attached"});
  await button("Explore").click();await label("Group 1").selectOption("region");await button("Add group").click();await label("Group 2").selectOption("product");
  await button("Run exploration").click();await page.getByRole("cell",{name:"Grand total",exact:true}).waitFor();
  const total=page.getByRole("row").filter({has:page.getByRole("cell",{name:"Grand total",exact:true})});
  assert.equal(Number(await total.locator("td").nth(2).textContent()),12);
  await label("Inspect group").selectOption("East");await button("View underlying records").click();
  await page.getByText("Underlying records · up to 100").waitFor();
  await button("Drill down").click();await button("Run exploration").click();await page.getByRole("cell",{name:"Grand total",exact:true}).waitFor();
  assert.equal(Number(await total.locator("td").nth(1).textContent()),6);
  await button("Drill up").click();
  await button("Time Series").click();await label("Time interval").selectOption("day");await button("Calculate time series").click();
  const gap=page.getByRole("row").filter({has:page.getByRole("cell",{name:"2024-01-03",exact:true})});
  await gap.waitFor();assert.equal(await gap.locator("td").nth(3).textContent(),"Missing period");
  const day=page.getByRole("row").filter({has:page.getByRole("cell",{name:"2024-01-02",exact:true})});
  assert.equal(Number(await day.locator("td").nth(4).textContent()),100);
  await button("Compare").click();
  await label("Compare by").selectOption("benchmark");await label("Reference value").fill("0");
  await label("Comparable unit or currency").fill("units");
  await label("Same units, currency and aggregation grain").check();await button("Calculate comparison").click();
  await page.getByRole("columnheader",{name:"Difference (%)",exact:true}).waitFor();
  const compare=page.locator("main table:visible tbody tr");
  assert.equal(Number(await compare.locator("td").nth(5).textContent()),12);assert.equal(await compare.locator("td").nth(6).textContent(),"NULL");
  const dl=page.waitForEvent("download");await button("Export results").click();assert.match((await dl).suggestedFilename(),/compare\.csv$/);
  await page.reload();await label("Saved analyses").selectOption({label:"Descriptive fixture"});
  await page.getByRole("heading",{name:"Automatic overview",exact:true}).waitFor();
  await page.goto(base+"/workspace/cleaning-studio");
  await label("Operation").selectOption("Uppercase");await label("Column").selectOption("region");
  await button("Preview changes").click();await page.getByText(/^4 affected rows/).waitFor();
  const prior=await label("Current dataset").inputValue();await button("Apply cleaned version").click();
  await page.waitForFunction(id=>document.querySelector('[aria-label="Current dataset"]')?.value!==id,prior);
  await page.goto(base+"/workspace/analytics");const version=await label("Analytics version").inputValue();
  assert.notEqual(version,prior);await label("Analytics version").selectOption(prior);
  await label("Saved analyses").selectOption({label:"Descriptive fixture"});
  await page.setViewportSize({width:375,height:800});await button("Dark theme").click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log("Module 7 weighted statistics, group totals, drill, missing-day and growth results, zero baseline, CSV export and saved analysis passed");
}
