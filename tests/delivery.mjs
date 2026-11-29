import assert from "node:assert/strict";
export async function verifyDelivery(page,base,commit){
 await page.addInitScript(()=>Object.defineProperty(navigator,"gpu",{value:undefined}));
 await page.goto(base+"/workspace/import-data");
 const csv="region,sales,units\nWest,12,2\nEast,24,4\nEast,30,5\n";
 await page.locator("input[type=file]").setInputFiles({name:"orders.csv",mimeType:"text/csv",buffer:Buffer.from(csv)});await commit();
 await page.goto(base+"/workspace/smart-assistant");
 const button=name=>page.getByRole("button",{name,exact:true});
 await page.getByText("Optional WebGPU model").click();assert.equal(await button("Download or load cached model").isDisabled(),true);
 async function ask(q){await page.getByLabel("Dataset question").fill(q);await button("Ask").click();}
 await ask("Average sales");await page.getByText("metric = 22.0",{exact:true}).waitFor();
 await ask("Chart sales by region");await page.getByRole("cell",{name:"54",exact:true}).waitFor();
 page.once("dialog",d=>d.accept());await button("Add dashboard chart").first().click();await page.getByText("Chart added to Dashboard Builder.").waitFor();
 await ask("Delete all the data");await page.locator("main [role=alert]").waitFor();
 await page.reload();await page.getByText("Average sales",{exact:true}).waitFor();console.log("Fallback, grounded average and grouped result, SQL refusal, confirmed chart and persistent history passed");
 await page.goto(base+"/workspace/reports");
 await page.getByLabel("Report title").fill("Quarterly sales");await page.getByLabel("Description",{exact:true}).fill("Local order analysis");
 for(const source of ["Dataset summary","KPI","Analytical findings","Cleaning summary","Data table"]){
   await page.getByLabel("Section source").selectOption(source);await button("Add section").click();
 }
 await page.getByLabel("Section source").selectOption({label:"Assistant charts · Chart sales by region"});await button("Add section").click();
 await page.locator(".ws-report svg").waitFor();await button("Save report").click();await button("Print preview").click();
 await page.reload();await page.getByRole("heading",{name:"Quarterly sales"}).waitFor();
 assert.equal(await page.locator(".ws-report-sections > section").count(),6);
 await page.emulateMedia({media:"print"});assert.equal(await page.locator(".ws-toolbar").isVisible(),false);await page.emulateMedia({media:"screen"});
 console.log("Saved report sections, real chart, query data and print stylesheet passed");
}
