import assert from "node:assert/strict";
export async function verifyBI(page,base,commit){
  await page.goto(base+"/workspace/import-data");
  const csv="day,region,sales,units\n2026-01-01,East,2,1\n2026-01-02,West,4,2\n2026-01-03,East,6,3\n2026-01-04,West,,4\n";
  await page.locator("input[type=file]").setInputFiles({name:"metrics.csv",mimeType:"text/csv",buffer:Buffer.from(csv)});
  await commit();
  await page.goto(base+"/workspace/analytics");
  const stat=name=>page.locator("dt").filter({hasText:new RegExp("^"+name+"$")}).locator("..").locator("dd");
  await page.locator(".ws-chart svg").waitFor();
  for(const [name,value] of Object.entries({Rows:4,Present:3,Sum:12,Mean:4,Median:4,Minimum:2,Maximum:6,"Sample SD":2,P25:3,P75:5,P95:5.8,"Distinct values":3,"Pearson r":1}))assert.ok(Math.abs(Number(await stat(name).textContent())-value)<1e-8,name);
  await page.getByLabel("Filter field").selectOption("region");await page.getByLabel("Equals",{exact:true}).fill("East");await page.getByRole("button",{name:"Apply filter"}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll("dt")].find(n=>n.textContent==="Sum")?.nextElementSibling.textContent==="8.0");
  await page.getByLabel("from",{exact:true}).fill("2026-01-02");
  await page.waitForFunction(()=>[...document.querySelectorAll("dt")].find(n=>n.textContent==="Rows")?.nextElementSibling.textContent==="1");
  console.log("Analytical statistics, correlation, date and category filters passed");
}
