import assert from "node:assert/strict";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {importVizFixture,route} from "./module9-core.mjs";
import {baseChart,importVizConfig,sourceOf} from "./module9-charts.mjs";

export async function verifyVizRecovery(chromium,base,options){
  const root=resolve("node_modules"),profile=await mkdtemp(resolve(root,"viz-recovery-")),external=[];
  let context,page;
  const field=name=>page.getByLabel(name,{exact:true}),button=name=>page.getByRole("button",{name,exact:true});
  async function start(){
    context=await chromium.launchPersistentContext(profile,{...options,serviceWorkers:"block"});
    await context.route("**/*",route=>{
      const origin=new URL(route.request().url()).origin;
      if(origin===new URL(base).origin)return route.continue();
      external.push(origin);return route.abort();
    });
    page=await context.newPage();page.setDefaultTimeout(15000);
  }
  try{
    await start();
    await importVizFixture(page,base,async()=>{await button("Import dataset").click();await page.waitForURL("**/data-preview");});
    const source=await sourceOf(page);
    const chart=baseChart(source,"column",{category:[{field:"region",agg:"none"}],value:[{field:"amount",agg:"sum"}]},{theme:"Dark"});
    chart.title="Saved edition";
    await importVizConfig(page,chart);
    await page.getByRole("heading",{name:"Saved edition",exact:true}).waitFor();
    await button("Save visualization").click();
    await button("Format").click();await field("Chart title").fill("Unsaved new title");
    await page.getByText("Draft saved locally.",{exact:true}).waitFor();
    await context.close();context=undefined;
    await start();
    await page.goto(base+route);
    await page.getByRole("heading",{name:"Unsaved new title",exact:true}).waitFor();
    await page.getByRole("img",{name:/Column visualization/}).locator("svg").first().waitFor();
    await button("Library").click();await button("Saved edition").click();
    await page.getByRole("heading",{name:"Saved edition",exact:true}).waitFor();

    await page.goto(base+"/workspace/projects");
    const download=page.waitForEvent("download");await button("Export backup (.zip)").click();
    const archive=await download,bytes=await readFile(await archive.path());
    assert.equal(bytes.subarray(0,2).toString(),"PK");
    await button("Create project").click();
    await page.getByRole("dialog").getByLabel("Project name").fill("Separate visual workspace");
    await page.getByRole("dialog").getByRole("button", { name: "Create project", exact: true }).click();
    await field("Current project").selectOption({label:"Separate visual workspace"});
    await importVizFixture(page,base,async()=>{await button("Import dataset").click();await page.waitForURL("**/data-preview");},"separate.csv","item,value\nOnly,7\n");
    await button("Library").click();
    await page.getByText("Save a visualization to build your project library.",{exact:true}).waitFor();
    await importVizConfig(page,chart);
    await page.getByText("This configuration references a dataset outside the project.",{exact:true}).waitFor();

    await page.goto(base+"/workspace/projects");
    await field("Restore backup").setInputFiles({name:archive.suggestedFilename(),mimeType:"application/zip",buffer:bytes});
    await page.getByText(/Backup restored|Restored project/).first().waitFor({timeout:5000}).catch(()=>{});
    await page.getByRole("heading",{name:"My workspace",exact:true}).waitFor();
    await page.goto(base+route);
    await page.getByRole("heading",{name:"Saved edition",exact:true}).waitFor();
    await page.getByRole("img",{name:/Column visualization/}).locator("svg").first().waitFor();
    const restored=(await sourceOf(page)).datasetId;
    assert.notEqual(restored,source.datasetId);
    await page.goto(base+"/workspace/cleaning-studio");
    await field("Operation").selectOption("Uppercase");
    await field("Column").selectOption("region");
    await button("Preview changes").click();
    await page.getByText(/^4 affected rows/).waitFor();
    await button("Apply cleaned version").click();
    await page.waitForFunction(id=>document.querySelector('[aria-label="Current dataset"]')?.value!==id,restored);
    const cleaned=await field("Current dataset").inputValue();
    await page.goto(base+route);
    assert.equal(await field("Visualization version").inputValue(),restored);
    await field("Visualization version").selectOption(cleaned);
    await button("Chart data").click();
    await page.getByRole("region",{name:"Chart canvas"}).getByRole("cell",{name:"EAST",exact:true}).waitFor();
    assert.deepEqual(external,[]);
    console.log("Draft and saved visualization browser restart, project isolation and remapped backup restore passed");
  }finally{
    await context?.close();
    if(dirname(resolve(profile))===root)await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200});
  }
}
