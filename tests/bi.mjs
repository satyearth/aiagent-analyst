import assert from "node:assert/strict";
export async function verifyBI(page,base,commit){
  await page.goto(base+"/workspace/import-data");
  const csv="day,region,sales,units,reading,latency\n2026-01-01,East,2,1,10,1\n2026-01-02,West,4,2,invalid,1\n2026-01-03,East,6,3,NaN,1\n2026-01-04,West,,4,30,100\n";
  await page.locator("input[type=file]").setInputFiles({name:"metrics.csv",mimeType:"text/csv",buffer:Buffer.from(csv)});
  await commit();
  await page.goto(base+"/workspace/analytics");
  const stat=name=>page.locator("dt").filter({hasText:new RegExp("^"+name+"$")}).locator("..").locator("dd");
  await page.locator(".ws-chart svg").waitFor();
  for(const [name,value] of Object.entries({Rows:4,Present:3,Sum:12,Mean:4,Median:4,Minimum:2,Maximum:6,"Sample SD":2,P25:3,P75:5,P95:5.8,"Distinct values":3,"Pearson r":1}))assert.ok(Math.abs(Number(await stat(name).textContent())-value)<1e-8,name);
  await page.getByLabel("Measure",{exact:true}).selectOption("reading");
  await page.waitForFunction(()=>[...document.querySelectorAll("dt")].find(n=>n.textContent==="Numeric count")?.nextElementSibling.textContent==="2");
  assert.equal(Number(await stat("Mean").textContent()),20);
  await page.getByLabel("Measure",{exact:true}).selectOption("latency");
  await page.waitForFunction(()=>[...document.querySelectorAll("dt")].find(n=>n.textContent==="IQR outliers")?.nextElementSibling.textContent==="1");
  await page.getByLabel("Measure",{exact:true}).selectOption("sales");
  await page.getByLabel("Filter field").selectOption("region");await page.getByLabel("Equals",{exact:true}).fill("East");await page.getByRole("button",{name:"Apply filter"}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll("dt")].find(n=>n.textContent==="Sum")?.nextElementSibling.textContent==="8.0");
  await page.getByLabel("from",{exact:true}).fill("2026-01-02");
  await page.waitForFunction(()=>[...document.querySelectorAll("dt")].find(n=>n.textContent==="Rows")?.nextElementSibling.textContent==="1");
  console.log("Analytical statistics, correlation, date and category filters passed");
  for(const kind of ["area","pie","donut","histogram","heatmap","box","scatter"]){
    if(kind==="scatter") await page.getByLabel("Dimension",{exact:true}).selectOption("units");
    await page.getByLabel("Chart",{exact:true}).selectOption(kind);
    await page.getByRole("img",{name:kind+" chart",exact:true}).locator("svg").waitFor();
  }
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
  assert.equal((await sql.innerText()).trim(),statement);
  await page.getByRole("button",{name:"Run query",exact:true}).evaluate(b=>{
    b.click();queueMicrotask(()=>[...document.querySelectorAll("button")].find(el=>el.textContent==="Cancel query").click());
  });
  await page.getByText("Query cancelled.",{exact:true}).waitFor();console.log("SQL aggregates, limits, restrictions, history, saved queries and chart passed");
  await page.setViewportSize({width:1550,height:1000});
  await page.goto(base+"/workspace/dashboard-builder");
  const button=name=>page.getByRole("button",{name,exact:true});
  await page.getByLabel("New dashboard name").fill("Operations");await button("Create dashboard").click();
  await button("Add widget").click();await page.getByLabel("Widget title").fill("Regional totals");
  await page.getByLabel("Chart",{exact:true}).selectOption("bar");await page.getByLabel("Dimension",{exact:true}).selectOption("region");
  await page.getByLabel("Drill into").selectOption("day");await button("Apply settings").click();
  const card=page.locator(".ws-widget").first();await card.getByText("Regional totals").waitFor();await card.locator("svg").waitFor();
  await button("Duplicate widget").click();await page.getByLabel("Widget title").fill("Total KPI");
  await page.getByLabel("Chart",{exact:true}).selectOption("kpi");await button("Apply settings").click();await page.getByText("12.0",{exact:true}).waitFor();
  await card.locator('svg path[fill="#625acb"]').first().click();
  await page.getByRole("button",{name:/Clear selection/}).waitFor();await page.waitForFunction(()=>[4,8].includes(Number(document.querySelector(".ws-kpi")?.textContent)));
  await page.getByRole("button",{name:/Clear selection/}).click();
  await page.getByLabel("On chart click").selectOption("Drill down");await card.locator('svg path[fill="#625acb"]').first().click();
  await page.getByRole("button",{name:/Clear selection/}).waitFor();
  await card.locator("svg text").filter({hasText:/2026-01/}).first().waitFor();
  await page.getByRole("button",{name:/Clear selection/}).click();
  await page.getByLabel("Widget source").selectOption({label:"Regional sales"});await page.getByLabel("Chart",{exact:true}).selectOption("table");
  await button("Apply settings").click();await page.getByRole("cell",{name:"East",exact:true}).waitFor();
  const tile=page.locator(".grid-stack-item").first();
  async function move(target,dx,dy){
    await target.scrollIntoViewIfNeeded();const box=await target.boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:16});await page.mouse.up();
  }
  const pos=()=>tile.evaluate(el=>{const {x,y,w,h}=el.gridstackNode;return [x,y,w,h];});
  const initial=await pos();await move(tile.locator(".ws-widget-title strong"),120,0);
  const moved=await pos();assert.notDeepEqual(moved.slice(0,2),initial.slice(0,2));
  await tile.hover();await move(tile.locator(".ui-resizable-se"),65,78);
  const resized=await pos();assert.notDeepEqual(resized.slice(2),moved.slice(2));
  await page.reload();await page.getByText("Regional totals",{exact:true}).waitFor();await page.getByRole("cell",{name:"East",exact:true}).waitFor();
  assert.equal(await page.locator(".ws-widget").count(),2);assert.deepEqual(await pos(),resized);
  await button("Presentation mode").click();assert.equal(await button("Configure").count(),0);await button("Edit dashboard").click();
  await page.getByLabel("Filter field",{exact:true}).selectOption("region");
  await page.getByLabel("Equals",{exact:true}).fill("West");await button("Apply filter").click();
  await page.waitForFunction(()=>document.querySelectorAll(".ws-widget tbody tr").length===1);
  assert.equal(await page.locator(".ws-widget tbody td").first().textContent(),"West");
  await button("Configure").last().click();await button("Delete widget").click();
  await page.waitForFunction(()=>document.querySelectorAll(".ws-widget").length===1);
  await button("Open sample dashboards").click();await page.getByRole("heading",{name:"Retail overview",exact:true}).waitFor();
  await page.locator(".ws-widget svg").first().waitFor();await page.getByLabel("Dashboard",{exact:true}).selectOption({label:"Product mix"});await page.getByRole("heading",{name:"Product mix",exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});await button("Presentation mode").click();
  await page.getByRole("button",{name:"Dark theme"}).click();
  await page.locator(".ws-widget svg").first().waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log("Real dashboard charts, saved-query source, cross-filter, drill, two persisted widgets, presentation and sample dashboards passed");
}
