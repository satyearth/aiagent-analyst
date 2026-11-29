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
  await page.goto(base+"/workspace/sql-editor");
  const sql=page.getByLabel("SQL query"),run=()=>page.getByRole("button",{name:"Run query",exact:true}).click();
  const statement='SELECT region, SUM(sales) AS total FROM dataset GROUP BY region ORDER BY total DESC';
  await sql.fill(statement);await run();await page.getByRole("cell",{name:"East",exact:true}).waitFor();
  assert.equal(Number(await page.locator("tbody tr").first().locator("td").nth(1).textContent()),8);
  await page.getByLabel("Query name").fill("Regional sales");await page.getByRole("button",{name:"Save query"}).click();
  await page.getByText("Saved queries (1)").waitFor();
  await page.getByLabel("Result view").selectOption("bar");await page.locator(".ws-chart svg").waitFor();
  for(const invalid of ["DELETE FROM dataset","SELECT * FROM other_table","SELECT * FROM read_csv('local.csv')","SELECT * FROM dataset; SELECT 1","SELECT * FROM dataset LIMIT 501"]){
    await sql.fill(invalid);await run();await page.locator("main [role=alert]").waitFor();
  }
  await page.reload();await page.getByText("Saved queries (1)").click();await page.getByRole("button",{name:"Regional sales"}).click();
  assert.equal(await sql.inputValue(),statement);
  await page.getByRole("button",{name:"Run query",exact:true}).evaluate(b=>{
    b.click();queueMicrotask(()=>[...document.querySelectorAll("button")].find(el=>el.textContent==="Cancel query").click());
  });
  await page.getByText("Query cancelled.",{exact:true}).waitFor();console.log("SQL aggregates, limits, restrictions, history, saved queries and chart passed");
}
