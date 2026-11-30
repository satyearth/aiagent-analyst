import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const cases = [
  ["Sales and Retail","retail-sales.csv","Revenue","Revenue","sum"],
  ["Finance","finance-ledger.csv","Ledger amount","Amount","sum"],
  ["Human Resources","hr-workforce.csv","Headcount","Employee_ID","distinct"],
  ["Marketing","marketing-campaigns.csv","Campaign spend","Spend_USD","sum"],
  ["E-commerce","ecommerce-orders.csv","Order count","Order_ID","distinct"],
  ["Education","education-outcomes.csv","Average marks","Final_Score","mean"],
  ["Healthcare","healthcare-visits.csv","Visit volume","Visit_ID","distinct"],
  ["Inventory","inventory-stock.csv","Stock on hand","Stock_On_Hand","sum"],
  ["Supply Chain","supply-chain-shipments.csv","Shipment count","Shipment_ID","distinct"],
  ["Customer Analytics","customer-analytics.csv","Customer count","Customer_ID","distinct"],
];
async function openTemplate(page){
  await page.getByRole("button",{name:"Explore",exact:true}).click();
  await page.getByRole("button",{name:"Business templates",exact:true}).click();
  return page.getByRole("region",{name:"Business templates",exact:true});
}
async function runTemplate(pane){
  const results=pane.getByRole("region",{name:"Business template results"});
  await pane.getByText("Confirm mappings and calculation assumptions",{exact:true}).click();
  assert.equal(await pane.getByRole("button",{name:"Run business template"}).isEnabled(),true);
  await pane.getByRole("button",{name:"Run business template"}).click();
  await results.or(pane.getByRole("alert")).first().waitFor();
  if(await pane.getByRole("alert").count())throw new Error(await pane.getByRole("alert").innerText());
  return results;
}

export async function verifyBusinessTemplates(page,base,commit){
  for(const [template,file,metric,col,operation] of cases){
    const content=await readFile(new URL("../public/samples/"+file,import.meta.url),"utf8");
    const [header,...rows]=content.trim().split(/\r?\n/).map(line=>line.split(","));
    const values=rows.map(r=>r[header.indexOf(col)]?.trim()).filter(Boolean);
    const total=values.reduce((sum,v)=>sum+Number(v),0);
    const expected=operation==="sum"?total:operation==="distinct"?new Set(values).size:total/values.length;
    await page.goto(base+"/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({name:file,mimeType:"text/csv",buffer:Buffer.from(content)});
    await commit();
    await page.goto(base+"/workspace/analytics");
    const pane=await openTemplate(page);
    await pane.getByRole("combobox",{name:"Business template",exact:true}).selectOption(template);
    assert.equal(await pane.getByRole("button",{name:"Run business template"}).isDisabled(),true);
    const result=await runTemplate(pane);
    const actual=Number(await result.getByRole("row").filter({has:page.getByRole("cell",{name:metric,exact:true})}).getByRole("cell").nth(1).innerText());
    assert.ok(Math.abs(actual-expected)<1e-8,`${template} ${metric}: expected ${expected}, got ${actual}`);
    if(template==="Sales and Retail"){
      await pane.getByText("Compare equal-length periods",{exact:true}).click();
      for(const [field,value] of [
        ["Previous period start","2026-10-01"],["Previous period end","2026-10-02"],
        ["Current period start","2026-10-03"],["Current period end","2026-10-04"],
      ])await pane.getByLabel(field,{exact:true}).fill(value);
      const compared=await runTemplate(pane);
      const comparison=await compared.getByRole("row").filter({has:page.getByRole("cell",{name:"Revenue",exact:true})}).getByRole("cell").allTextContents();
      const sumDates=(from,until)=>rows.filter(r=>r[0]>=from&&r[0]<=until).reduce((sum,r)=>sum+Number(r[header.indexOf(col)]),0);
      const current=sumDates("2026-10-03","2026-10-04"),previous=sumDates("2026-10-01","2026-10-02");
      assert.deepEqual(comparison.slice(1,4).map(Number),[current,previous,current-previous]);
      await pane.getByRole("textbox",{name:"Template configuration name"}).fill("Retail fixture");
      await pane.getByRole("button",{name:"Save template configuration"}).click();
      await pane.getByText("Template configuration saved.",{exact:true}).waitFor();
      await page.reload();
      const restored=await openTemplate(page);
      await restored.getByRole("combobox",{name:"Saved template configuration"}).selectOption("Retail fixture");
      assert.equal(await restored.getByRole("combobox",{name:"Map Revenue",exact:true}).inputValue(),"Revenue");
    }
  }
  console.log("Ten schema-mapped business templates, confirmed metrics, period comparison and saved mappings passed");
}
