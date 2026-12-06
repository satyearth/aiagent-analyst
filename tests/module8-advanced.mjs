import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {dirname,resolve} from "node:path";

export async function verifyStudioAdvanced(chromium,base,options){
  const root=resolve("node_modules");
  const profile=await mkdtemp(resolve(root,"studio-test-"));
  const external=[];
  let context;
  async function launch(){
    context=await chromium.launchPersistentContext(profile,{...options,serviceWorkers:"block"});
    await context.route("**/*",route=>{
      const origin=new URL(route.request().url()).origin;
      if(origin===new URL(base).origin)return route.continue();
      external.push(origin);
      return route.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    return page;
  }
  let page;
  const button=name=>page.getByRole("button",{name,exact:true});
  const label=name=>page.getByLabel(name,{exact:true});
  const cell=name=>page.getByRole("cell",{name,exact:true}).first();
  const editor=()=>label("SQL query");
  const run=()=>button("Run query").click();
  const alerts=()=>page.locator("main [role=alert]").first();
  async function result(value){
    await cell(value).or(alerts()).first().waitFor();
    if(await alerts().isVisible())throw Error(await alerts().innerText());
  }
  try{
    page=await launch();
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name:"workbook.csv",mimeType:"text/csv",buffer:Buffer.from("code,amount\nE,4\nW,3\nE,7\n")});
    await button("Import dataset").click();
    await page.waitForURL("**/data-preview");
    await page.goto(base+"/workspace/sql-editor");

    await editor().fill("select sum(amount) as value from dataset");
    await page.getByText("Editor settings and examples",{exact:true}).click();
    await button("Format SQL").click();
    await page.waitForFunction(()=>document.querySelector('[aria-label="SQL query"]')?.textContent?.startsWith("SELECT"));
    await run();await result("14");

    await page.getByText("Local views (0)",{exact:true}).click();
    await label("View name").fill("totals");
    await button("Save result as view").click();
    await page.getByRole("dialog").getByRole("button", { name: "Save view", exact: true }).click();
    await button("Preview view SQL").click();
    await run();await result("14");

    await page.getByText("Compare queries",{exact:true}).click();
    await label("Comparison SQL").fill("SELECT 14.05 AS value");
    await label("Numeric tolerance").fill("0.1");
    await button("Run comparison").click();
    await page.getByText(/0 unmatched rows/).waitFor();
    await label("Comparison SQL").fill("SELECT 16 AS value");
    await button("Run comparison").click();
    await page.getByText(/1 unmatched rows/).waitFor();

    await page.getByText("SQL learning and function reference",{exact:true}).click();
    await button("Beginner · Filter and sort transactions").click();
    await button("Open worked example").click();
    await button("Verify editor answer").click();
    await page.getByText("Your result matches the expected rows.",{exact:true}).waitFor();
    await page.getByText("Business query templates",{exact:true}).click();
    const domains=await label("Template domain").locator("option").allTextContents();
    assert.equal(domains.length,10);
    for(const domain of domains){
      await label("Template domain").selectOption(domain);
      await label("Query template").selectOption("Top N");
      await label("Measure field").selectOption("amount");
      await label("Confirm field meaning, units and row grain").check();
      await button("Open template in editor").click();
      assert.match(await editor().innerText(),/SUM\("amount"\)/);
    }
    await run();await result("11");

    await button("New query tab").click();
    await page.locator("summary").getByText("Manage tabs", { exact: true }).click();
    await label("Tab name").fill("Parameter draft");
    const statement="SELECT SUM(amount) AS value FROM dataset WHERE code=$group";
    await editor().fill(statement);
    await label("group parameter value").fill("E");
    await page.getByText("Draft saved locally.",{exact:true}).waitFor();
    await context.close();
    context=undefined;

    page=await launch();
    await page.goto(base+"/workspace/sql-editor");
    assert.equal(await editor().innerText(),statement);
    assert.equal(await label("group parameter value").inputValue(),"E");
    await run();await result("11");
    await page.getByText("Local views (1)",{exact:true}).click();
    await button("Preview view SQL").click();await run();await result("14");
    await page.getByText("SQL learning and function reference",{exact:true}).click();
    await page.getByText("1 of 6 exercises verified.",{exact:true}).waitFor();

    await page.goto(base+"/workspace/projects");
    await button("Create project").click();
    await page.getByRole("dialog").getByLabel("Project name").fill("Separate project");
    await page.getByRole("dialog").getByRole("button", { name: "Create project", exact: true }).click();
    await label("Current project").selectOption({label:"Separate project"});
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name:"separate.csv",mimeType:"text/csv",buffer:Buffer.from("value\n2\n")});
    await button("Import dataset").click();
    await page.waitForURL("**/data-preview");
    await page.goto(base+"/workspace/sql-editor");
    await editor().fill("SELECT * FROM workbook");
    await run();await alerts().waitFor();
    assert.match(await alerts().innerText(),/Unknown project table: workbook/);
    assert.deepEqual(external,[]);
    console.log("SQL Studio formatting, local views, comparison, exercises, draft and bound value restart recovery passed");
  }finally{
    await context?.close();
    if(dirname(resolve(profile))===root)await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});
  }
}
