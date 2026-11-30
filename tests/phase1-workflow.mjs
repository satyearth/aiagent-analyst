import assert from "node:assert/strict";

export async function verifyPhase1Workflow(page,base,commit){
  const goto=path=>page.goto(base+"/workspace/"+path);
  const button=name=>page.getByRole("button",{name,exact:true});
  const label=name=>page.getByLabel(name,{exact:true});
  async function expectText(text){
    const target=page.getByText(text).first(),error=page.locator("main [role=alert]");
    await target.or(error).first().waitFor();
    if(await error.count())throw Error(await error.innerText());
    await target.waitFor();
  }
  async function dataset(name){await label("Current dataset").selectOption({label:name});}
  async function preview(){await button("Preview pipeline").click();await expectText(/output rows ·/);return page.locator("main .ws-grid-scroll tbody");}
  async function confirm(){const old=await label("Current dataset").inputValue();await button("Confirm new dataset").click();await page.waitForFunction(id=>document.querySelector('[aria-label="Current dataset"]').value!==id,old);}
  async function upload(name,csv){await goto("import-data");await page.locator("input[type=file]").setInputFiles({name,mimeType:"text/csv",buffer:Buffer.from(csv)});await commit();}
  await goto("import-data");await page.getByRole("tab",{name:/Sample Datasets/}).click();
  await button("Import multi-table retail project").click();await page.waitForURL("**/data-preview");
  await dataset("January_Sales.xlsx");await goto("transform-data");
  await label("Pipeline source").selectOption({label:"January_Sales.xlsx"});await label("Action").selectOption("Append");await label("February_Sales.xlsx").check();
  await label("Output / recipe name").fill("Retail facts");await preview();
  await button("Save recipe as copy").click();await button("Load Retail facts").waitFor();await confirm();
  await goto("data-model");
  const selectTable=async (control,pattern)=>{const select=label(control);const options=await select.locator("option").allTextContents();await select.selectOption({label:options.find(n=>pattern.test(n))});};
  for(const [pattern,key] of [[/^Products.csv$/,"Product_ID"],[/^Customers · Customer/i,"Customer_ID"]]){
    await selectTable("Left table",/^Retail facts$/);await selectTable("Right table",pattern);
    await page.getByLabel(/^Left keys/).fill(key);await page.getByLabel(/^Right keys/).fill(key);
    await button("Inspect relationship").click();await expectText(/Left \/ right duplicates/);await button("Confirm relationship").click();
    await button("Confirm relationship").waitFor({state:"hidden"});
  }
  await button("Validate model").click();await page.locator("main [role=status]").waitFor();
  const edgeToggle=page.locator('main input[type=checkbox]').first();await edgeToggle.click();await page.waitForFunction(()=>!document.querySelector('main input[type=checkbox]').checked);await edgeToggle.click();await page.waitForFunction(()=>document.querySelector('main input[type=checkbox]').checked);
  await button("Save measure").click();await label("Measure").waitFor();
  await selectTable("Right table",/^Products.csv$/);await label("Group by Products.csv").selectOption("Category");
  await button("Run model query").click();await expectText("Furniture");const sums=await page.locator("main .ws-grid-scroll tbody tr td:last-child").allTextContents();
  const total=sums.reduce((s,v)=>s+Number(v),0);
  assert.ok(total>0);
  await label("Filter table").selectOption({label:"Products.csv"});await label("Filter field").selectOption("Category");await label("Matching value").fill("Furniture");await button("Run model query").click();
  await page.waitForFunction(()=>document.querySelectorAll("main .ws-grid-scroll tbody tr").length===1);
  assert.ok(Number(await page.locator("main .ws-grid-scroll tbody tr td:last-child").innerText())<total);
  await page.reload();
  await button("Remove relationship").first().waitFor();assert.equal(await button("Remove relationship").count(),2);
  const card=button("Move Retail facts");await card.scrollIntoViewIfNeeded();const box=await card.boundingBox();
  const startX=await card.locator("..").evaluate(el=>parseFloat(el.style.left));
  await page.mouse.move(box.x+20,box.y+10);await page.mouse.down();await page.mouse.move(box.x+52,box.y+36,{steps:5});await page.mouse.up();
  const savedX=(startX+32)+"px";
  await page.waitForFunction(x=>{
    const handle=document.querySelector('[aria-label="Move Retail facts"]');
    return handle?.parentElement?.style.left===x && !handle.matches(":disabled");
  },savedX);
  await page.reload();await card.waitFor();
  assert.equal(await card.locator("..").evaluate(el=>el.style.left),savedX);
  await button("Zoom out").click();await page.getByText("80%",{exact:true}).waitFor();
  await label("Start").fill("2024-02-28");await label("End").fill("2024-03-01");await button("Generate date table").click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="Current dataset"] option:checked')?.textContent==="Calendar.parquet");
  await goto("data-preview");await expectText("2024-02-29");
  await upload("employee.csv","employee,dept,salary,seq\nAna,A,100,1\nAnna,A,,2\nBen,B,300,3\n");
  await goto("cleaning-studio");await label("Operation").selectOption("Forward fill");await label("Column").selectOption("salary");
  await label("Order by (ties use remaining columns)").selectOption("seq");await button("Preview changes").click();await expectText(/1 affected rows/);
  await label("Recipe name").fill("Salary fill");await button("Queue current operation").click();await button("Save cleaning recipe").click();await button("Load Salary fill").waitFor();
  await button("Preview recipe").click();await expectText(/3 expected rows/);await button("Confirm recipe").click();await label("Current dataset").locator("option:checked").filter({hasText:"Salary fill"}).waitFor({state:"attached"});
  await goto("data-preview");assert.deepEqual(await page.locator("tbody tr td:nth-child(3)").allTextContents().then(async v=>{if(v.length)return v;await page.locator("tbody td").first().waitFor();return page.locator("tbody tr td:nth-child(3)").allTextContents();}),["100","100","300"]);
  await upload("finance.csv","seq,amount\n1,10\n2,20\n3,30\n");
  await goto("transform-data");await label("Input field").fill("amount");await label("Second field / order").fill("seq");
  await page.getByText("Visual formula builder").click();await button("Running total").click();const result=await preview();
  assert.deepEqual(await result.locator("tr td:last-child").allTextContents(),["10","30","60"]);
  await label("Output / recipe name").fill("Finance totals");await confirm();
  await button("Refresh derived dataset").click();await label("Pipeline source").selectOption({label:"employee.csv"});await button("Preview pipeline").click();await page.getByRole("alert").filter({hasText:"Incompatible replacement source"}).waitFor();await label("Pipeline source").selectOption({label:"finance.csv"});await preview();await button("Confirm refresh").click();await button("Confirm refresh").waitFor({state:"hidden"});
  console.log("Retail append, two relationships, measure, leap day, employee recipe, finance running total and derived refresh passed");
}
