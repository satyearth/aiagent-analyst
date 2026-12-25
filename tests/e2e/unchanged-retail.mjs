import assert from "node:assert/strict";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

export async function unchangedRetail(chromium,options,base){
  const folder=await mkdtemp(join(tmpdir(),"analyst-retail-"));
  const external=[];
  let context,page;
  async function open(){
    context=await chromium.launchPersistentContext(folder,{...options,serviceWorkers:"block"});
    await context.route("**/*",route=>{
      if(new URL(route.request().url()).origin===new URL(base).origin)return route.continue();
      external.push(new URL(route.request().url()).origin);
      return route.abort();
    });
    page=await context.newPage();
    page.setDefaultTimeout(45000);
  }
  async function numbers(selector=".db-kpi-cell"){
    await page.locator(selector).first().waitFor();
    return page.locator(selector).evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[
      n.querySelector("span").textContent,n.querySelector("strong").textContent
    ])));
  }
  const expected=JSON.parse(await readFile("tests/fixtures/messy-500.expected.json","utf8")).totals;
  const metrics=["Orders","Units sold","Gross sales","Discounts","Net sales","COGS","Gross profit","Operating expenses","Operating result","Stock quantity","Out-of-stock products"];
  const fixtures=[
    ["AnalysisLab_Messy_500.xlsx",["records","units","gross","discount","net","cost","profit","expenses","result","stock","zero"].map(k=>expected[k])],
    ["AnalysisLab_Real_World_Test.xlsx",[240,702,null,null,799098,474495,324603,408450,-83847,358,1]]
  ];
  try{
    await open();
    for(const [file,answers] of fixtures){
      await page.goto(base+"/upload");
      await page.getByLabel("Choose Excel workbook").setInputFiles("tests/fixtures/"+file);
      await page.waitForFunction(()=>location.pathname==="/preview"||document.querySelector("main")?.innerText.includes("Open Original Workbook"));
      if(!page.url().endsWith("/preview"))await page.getByRole("button",{name:"Open Original Workbook"}).click();
      await page.locator(".wb-tab-strip .wb-tab").last().click();
      await page.getByRole("link",{name:"Clean workbook",exact:true}).click();
      await page.getByRole("link",{name:"Skip cleaning",exact:true}).click();
      await page.getByRole("link",{name:"Generate Dashboard"}).click();
      const dash=await numbers();
      for(const [i,value] of answers.entries()){
        if(value===null)continue;
        assert.equal(Number(dash[metrics[i]]?.replace(/[₹,\s]/g,"").replace("−","-")),value,metrics[i]+JSON.stringify(dash));
      }
      await page.getByLabel("Channel",{exact:true}).selectOption({index:1});
      await page.waitForFunction(old=>document.querySelector(".db-kpi-val")?.textContent!==old && document.querySelector(".db-kpi-val"),dash["Net sales"]);
      const filtered=await numbers();
      await page.reload();
      assert.deepEqual(await numbers(),filtered);
      await page.getByRole("button",{name:"Reset filters"}).click();
      await page.getByText(dash["Net sales"],{exact:true}).first().waitFor();
      assert.deepEqual(await numbers(),dash);
      await page.getByRole("link",{name:"Prepare PDF Report"}).click();
      assert.deepEqual(await numbers(".rp-kpi-card"),dash);
      const [dl]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Download PDF Report"}).click()]);
      const pdf=(await readFile(await dl.path())).toString("latin1");
      for(const v of Object.values(dash))assert.ok(pdf.includes("("+v.replace("₹","INR ").replace("−","-")+")"),v);
      await context.close();
      await open();
      await page.goto(base+"/dashboard");
      assert.deepEqual(await numbers(),dash);
      console.log("PASS unchanged",file,"KPIs, filters, PDF and restart");
    }
    assert.deepEqual(external,[]);
  }finally{
    await context?.close();
    await rm(folder,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(() => {});
  }
}
