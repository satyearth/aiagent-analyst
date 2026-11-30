import assert from "node:assert/strict";

export async function verifyStudioWorkerRecovery(page,base,commit){
  await page.goto(base+"/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name:"worker-recovery.csv",mimeType:"text/csv",buffer:Buffer.from("amount\n4\n8\n"),
  });
  await commit();
  await page.route("**/duckdb/duckdb-browser-mvp.worker.js",route=>route.fulfill({status:503,body:"Local worker fixture outage"}),{times:1});
  await page.goto(base+"/workspace/sql-editor");
  await page.getByLabel("SQL query",{exact:true}).fill("SELECT SUM(amount) FROM dataset");
  const run=page.getByRole("button",{name:"Run query",exact:true});
  await run.click();
  const alert=page.locator("main [role=alert]").first();
  await alert.waitFor();
  assert.match(await alert.innerText(),/local data worker stopped/i);
  await run.click();
  await page.getByRole("cell",{name:"12",exact:true}).waitFor();
  console.log("SQL Studio recovered from a local worker load failure without reloading the page");
}
