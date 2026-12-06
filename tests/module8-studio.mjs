import assert from "node:assert/strict";

export async function verifyStudio(page,base,commit){
  const button=name=>page.getByRole("button",{name,exact:true});
  const field=name=>page.getByLabel(name,{exact:true});
  async function upload(name,csv){
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name,mimeType:"text/csv",buffer:Buffer.from(csv)});
    await commit();
  }
  await upload("regions.csv","code,city\nE,East\nW,West\n");
  await upload("orders.csv","code,total\nE,4\nW,3\nE,7\n");
  await page.goto(base+"/workspace/sql-editor");
  const editor=field("SQL query");
  async function success(sql,name,action="Run query"){
    await editor.fill(sql);await button(action).click();
    const target=page.getByRole("cell",{name,exact:true}).first(), error=page.locator("main [role=alert]").first();
    await target.or(error).waitFor();
    if(await error.isVisible())throw Error(await error.innerText());
    await target.waitFor();
  }
  const grouped="WITH grouped AS (SELECT r.city, SUM(o.total) AS amount FROM dataset o JOIN regions r ON o.code=r.code GROUP BY r.city) SELECT city, amount, RANK() OVER (ORDER BY amount DESC) AS ranking FROM grouped ORDER BY ranking";
  await success(grouped,"East");
  assert.deepEqual(await page.locator("tbody tr").first().locator("td").allTextContents(),["East","11","1"]);
  await page.locator("summary").getByText("Run options", {exact: true}).click();
  await editor.fill(grouped);await button("Explain").click();await page.getByRole("heading",{name:"Execution plan",exact:true}).waitFor();
  assert.match(await field("DuckDB execution plan").innerText(),/JOIN|HASH_GROUP_BY/);
  await button("Explain analyze").click();
  await field("DuckDB execution plan").waitFor();
  assert.match(await field("DuckDB execution plan").innerText(),/Total Time|QUERY/);
  await success("SELECT 3 AS n UNION ALL SELECT 4 AS n","4");
  await success("SELECT * FROM dataset PIVOT (SUM(total) FOR code IN ('E','W'))","11");
  await success("SELECT * FROM (SELECT 1 AS a, 2 AS b) UNPIVOT (value FOR item IN (a,b))","a");
  await success("WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<5) SELECT * FROM seq ORDER BY n","5");
  await success("SELECT COUNT(*) AS joined FROM dataset CROSS JOIN regions","6");
  await success("SELECT COUNT(*) AS seen FROM dataset SEMI JOIN regions USING (code)","3");
  await success("SELECT DISTINCT code FROM dataset INTERSECT SELECT code FROM regions","W");
  await success("SELECT code, SUM(total) AS amount FROM dataset GROUP BY ROLLUP(code) ORDER BY amount DESC","14");
  await success("SELECT code, MEDIAN(total) OVER (PARTITION BY code) AS middle FROM dataset QUALIFY ROW_NUMBER() OVER (PARTITION BY code ORDER BY total)=1","5.5");
  await success("SELECT 40 AS x; SELECT 42 AS x LIMIT 1","40","Run all");
  await button("Statement 2").click();await page.getByRole("cell",{name:"42",exact:true}).waitFor();
  for(const query of [
    "SELECT * FROM external_catalog.example",
    "WITH other AS (SELECT * FROM read_csv('local.csv')) SELECT * FROM other",
    "SELECT * FROM (SELECT * FROM unknown_table)",
    "SELECT current_setting('secret')",
    "SELECT 1; DELETE FROM dataset",
    "SELECT * FROM dataset LIMIT 501",
    "WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<1001) SELECT * FROM seq",
  ]){
    await editor.fill(query);await button("Run all").click();await page.locator("main [role=alert]").waitFor();
  }
  await success('SELECT SUM("total") FROM "dataset"',"14");
  await field("Export format").selectOption("tsv");
  const download=page.waitForEvent("download");await button("Download data").click();
  assert.equal((await download).suggestedFilename(),"orders-query.tsv");
  console.log("SQL Studio joins, CTEs, ranking, set queries, scripts, execution plans, recursive validation and TSV export passed");
}
