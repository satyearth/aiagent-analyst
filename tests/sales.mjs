import assert from "node:assert/strict";
import { xlsx } from "./integration/intelligent-workbook.mjs";

export async function verifySales(page, base) {
  const header = ["Sale Date","Customer Name","City","State","Region","Product Category","Product Name","Quantity","Price per Unit","Sales Amount"];
  const rows = [
    ["2026-01-01","Alex","Leeds","Yorkshire","North","Home","Chair",2,25,50],
    ["2026-01-31","Alex","Leeds","Yorkshire","North","Home","Desk",1,100,100],
    ["2026-02-01","Jo","Oxford","Oxon","South","Books","Atlas",3,20,60],
    ["2026-02-28","Alex","Oxford","Oxon","South","Books","Guide",2,15,31],
    ["2026-03-01","Jo","Oxford","Oxon","South","Home","Desk",1,100,100],
    ["2026-03-10","Jo","Leeds","Yorkshire","North","Books","Guide",2,15,30],
  ];
  async function upload(matrix, sheets) {
    await page.goto(base+"/upload");
    await page.getByLabel("Choose Excel workbook").setInputFiles({
      name:"Sales analysis.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:xlsx(sheets ?? [["Sales",matrix]])
    });
    await page.waitForFunction(()=>location.pathname==="/preview" || document.querySelector("main")?.innerText.includes("Open Original Workbook"));
    if (!page.url().endsWith("/preview")) await page.getByRole("button",{name:"Open Original Workbook"}).click();
    await page.locator(".ss-table").waitFor();
  }
  async function dashboard() {
    await page.goto(base+"/dashboard");
    await page.locator(".bn-metrics").waitFor({timeout:30000}).catch(async e=>{throw Error((await page.locator('main').innerText())+' '+e.message);});
    return page.locator("main").innerText();
  }
  await upload([header,...rows]);
  await page.goto(base+"/clean");
  await page.locator(".sc-panel-sub").filter({hasNotText:"Scanning"}).waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(),/near-duplicate|Identical records|Enable enhanced local/i);
  await dashboard();
  await page.getByRole("button",{name:"All charts"}).click();
  const text=await page.locator("main").innerText();
  assert.match(text,/Recorded sales\s+371/);
  assert.match(text,/Sales records\s+6/);
  assert.match(text,/Units sold\s+11/);
  assert.match(text,/Average per record\s+61.83/);
  assert.doesNotMatch(text,/Orders\s+6|Gross profit/i);
  assert.match(text,/1 discrepancy/);
  assert.match(text,/-39.3%/);
  for (const dimension of ["product category","product name","city","state","region","customer name","region / state","state / city"]) assert.ok(text.includes("by "+dimension),dimension);
  assert.match(text,/Monthly quantity/);
  const monthlySales = page.locator(".bn-plots section").filter({hasText:"Monthly recorded sales"}).first();
  await monthlySales.getByText("View details",{exact:true}).click();
  const february = await monthlySales.locator("details[open] tbody tr").filter({hasText:"2026-02"}).locator("td").allTextContents();
  assert.deepEqual(february.slice(-3).map(Number),[91,5,241],"February sales, units, and cumulative sales");
  assert.match(text,/Unit price distribution/);
  assert.match(text,/Recorded sales distribution/);
  if (process.env.REAL_WORKBOOK_SCREENSHOTS) await page.screenshot({path:process.env.REAL_WORKBOOK_SCREENSHOTS+"/chapter7.png",fullPage:true});
  await page.getByLabel("Dashboard filters").getByLabel("Product Category",{exact:true}).selectOption("Books");
  await page.locator(".bn-metric strong").filter({hasText:/^121$/}).waitFor();
  await monthlySales.locator(".db-actions summary").click();
  await page.getByRole("button",{name:"Hide Monthly recorded sales",exact:true}).click();
  await page.getByRole("link",{name:"Prepare PDF Report"}).click();
  await page.locator(".rp-sheet").first().waitFor();
  assert.match(await page.locator("main").innerText(),/Recorded sales\s+121/);
  assert.equal(await page.getByRole("heading",{name:"Monthly recorded sales",exact:true}).count(),0);
  await upload([[...header,"Order ID"],...rows.map((r,i)=>[...r,"A"+Math.floor(i/2)])]);
  assert.match(await dashboard(),/Orders\s+3/);
  const mixed = rows.map((r,i)=>[...r,i%2?"INR":"EUR"]);
  mixed[0][2] = "  Leeds  ";
  await upload([[...header,"Currency"],...mixed]);
  await page.goto(base+"/clean");
  await page.getByRole("button",{name:"Review recommended changes"}).click();
  const approval = page.getByRole("dialog");
  assert.match(await approval.innerText(), /Money totals are hidden/);
  assert.doesNotMatch(await approval.innerText(), /371/);
  await page.keyboard.press("Escape");
  await approval.waitFor({state:"hidden"});
  assert.match(await dashboard(),/different or missing currency/);
  assert.doesNotMatch(await page.locator(".bn-metrics").innerText(),/371/);

  const controls = page.getByLabel("Dashboard filters");
  await controls.getByLabel("Group by").selectOption("Currency");
  const currency = controls.getByLabel("Currency", {exact:true});
  await currency.selectOption("EUR");
  await page.locator(".db-kpi-val").filter({hasText:"€210"}).waitFor();
  await currency.selectOption("INR");
  await page.locator(".db-kpi-val").filter({hasText:"₹161"}).waitFor();
  await page.getByRole("link",{name:"Prepare PDF Report"}).click();
  await page.locator(".rp-kpi-value").filter({hasText:"₹161"}).waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /€210/);

  const conflicting = header.map(h => h === "Sales Amount" ? "Sales Amount (USD)" : h);
  await upload([[...conflicting,"Currency"],...rows.map(r=>[...r,"EUR"])]);
  assert.match(await dashboard(), /currency column and amount headings/);
  assert.doesNotMatch(await page.locator(".bn-metrics").innerText(),/371/);

  const monthly = (month,offset) => [[...header,"Order ID"],...rows.slice(offset,offset+2).map((r,i)=>[...r,month+i])];
  await upload(null,[["January",monthly("Jan",0)],["February",monthly("Feb",2)]]);
  await dashboard();
  await page.getByLabel(/Combine non-overlapping/).check();
  await page.locator(".bn-metric strong").filter({hasText:/^241$/}).waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(),/Orders\s+4/);
  await upload(null,[["January",monthly("Jan",0)],["February",monthly("Jan",2)]]);
  await dashboard();
  assert.equal(await page.getByLabel(/Combine non-overlapping/).count(),0);
  assert.match(await page.locator("main").innerText(),/repeated IDs/);

  // Original text values, alternative headers, reversed sheets and ambiguous budgets.
  const ledger=[["Entry Date","Direction","Spending Category","Entry Amount"],
    ["2025-01-01","Inflow","Fees","₹ 1,200"],["2025-01-05","Outflow","Travel","₹300"],
    ["2025-01-06","Outflow","Travel","₹-20"],["2025-02-02","Inflow","Fees","₹800"]];
  const plan=[["Calendar Month","Cost Category","Planned Spend"],["2025-01","Travel","₹ 400"],["2025-02","Travel","₹500"]];
  await upload(null,[["Targets",plan],["Journal",ledger]]);
  await dashboard();
  const values=()=>page.locator(".db-kpi-cell").allTextContents();
  assert.ok((await values()).some(x=>x.includes("Net cash flow₹1,720")));
  assert.ok((await values()).some(x=>x.includes("Budget remaining₹620")));
  await upload(null,[["Journal",ledger],["Targets",[...plan,plan[1]]]]);
  await dashboard();
  assert.ok(!(await values()).some(x=>x.includes("Budget remaining")));
  await upload(null,[["Journal",[...ledger,["2025-02-03","Outflow","Travel",null]]]]);
  await page.goto(base+"/dashboard");
  await page.getByText(/Check amounts, currency/).first().waitFor({state:"attached"});
  assert.equal(await page.locator(".db-kpi-cell").count(),0);

  // A missing reorder threshold must not count as a product safely above its limit.
  const stock = [["Product ID","Stock Quantity","Reorder Level"],
    ["P01",0,5],["P02",6,null],["P03",7,7],["P04",3,4]];
  await upload(null,[["Sales",[header,...rows]],["Depot",stock]]);
  await dashboard();
  const inventory = await page.locator(".db-kpi-cell").allTextContents();
  assert.ok(inventory.some(label => label.includes("Stock quantity") && label.includes("16")));
  assert.ok(!inventory.some(label => label.includes("Below reorder level")));
  assert.match(await page.locator("main").textContent(), /missing thresholds/);

  const history = [["Item ID","Stock Date","Depot Code","Units on Hand"],
    ["K1","2026-01-31","East",10],["K1","2026-01-31","East",12],
    ["K1","2026-02-28","East",4],["K1","2026-02-28","West",7]];
  await upload(null, [["Depot counts",history]]);
  assert.match(await dashboard(), /Stock units\s+11/);
  assert.match(await page.locator("main").textContent(), /Stock trends are unavailable/);
  assert.doesNotMatch(await page.locator("main").textContent(), /Stock changed by/);

  // Compare marks only after putting different subject scales on equal terms.
  const exams = [["Student ID","Subject ID","Obtained Marks"],
    ["S1","M",40],["S1","L",90],["S2","M",20],["S2","L",50],["S3","M",0],["S3","L",null]];
  async function gradedReport(passMark) {
    const courses = [["Subject ID","Subject Name","Maximum Marks","Pass Marks"],
      ["M","Mechanics",50,25],["L","Literature",100,passMark]];
    await upload(null,[["Exam results",exams],["Courses",courses]]);
    await page.goto(base+"/clean");
    await page.locator(".sc-custom > summary").click();
    await page.getByRole("button",{name:"Select verified fixes & links"}).click();
    await page.getByRole("button",{name:/Review selection/}).click();
    await page.getByRole("button",{name:"Approve & Clean"}).click();
    await page.waitForURL("**/cleaned");
    await dashboard();
    return page.locator(".db-kpi-cell").evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[
      n.querySelector("span").textContent,n.querySelector("strong").textContent
    ])));
  }
  const mixedScores = await gradedReport(60);
  assert.equal(mixedScores["Mean score (%)"],"52%");
  assert.equal(mixedScores["Graded results"],"5");
  assert.equal(mixedScores["Missing marks"],"1");
  assert.equal(mixedScores["Subject pass rate"],"40%");
  assert.equal(mixedScores["Total marks"],undefined);
  await page.getByRole("link",{name:"Prepare PDF Report"}).click();
  await page.locator(".rp-kpi-value").filter({hasText:"52%"}).waitFor();
  assert.match(await page.locator("main").innerText(), /different maximum marks/);
  await page.getByRole("link",{name:"Back to Dashboard"}).click();
  await page.getByLabel("Subject",{exact:true}).selectOption("Mechanics");
  await page.locator(".db-kpi-val").filter({hasText:"33.3333%"}).waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(), /Mean score\s+20/);
  const invalidThreshold = await gradedReport(110);
  assert.equal(invalidThreshold["Mean score (%)"],"52%");
  assert.equal(invalidThreshold["Subject pass rate"],undefined);
  assert.match(await page.locator("main").textContent(), /out-of-range threshold/);

  // Neither identifier alone is safe. Each store has its own product cost.
  const sales=[["Order ID","Product ID","Store ID","Quantity","Unit Price (INR)","Discount (INR)"],
    ["A","X","W",1,100,0],["B","Y","W",1,100,0],["C","X","E",1,100,0],
    ["D","Y","E",1,100,0],["E","X","W",1,100,0],["F","Y","E",1,100,0]];
  const products=[["Product ID","Store ID","Unit Cost (INR)"],["X","W",10],["Y","W",20],["X","E",30],["Y","E",40]];
  await upload(null,[["Sales",sales],["Products",products]]);
  await dashboard();
  assert.doesNotMatch(await page.locator(".bn-metrics").innerText(),/Gross profit/);
  await page.getByRole("button",{name:/Connect Sales.*Products/}).click();
  await page.locator(".bn-metric").filter({hasText:"Gross profit"}).waitFor();
  assert.match(await page.locator(".bn-metrics").innerText(),/Gross profit\s+₹450/);
  await upload(null,[["Sales",sales],["Products",[...products,["X","W",900]]]]);
  await dashboard();
  await page.getByRole("link",{name:"Prepare PDF Report"}).waitFor();
  assert.doesNotMatch(await page.locator(".bn-metrics").innerText(),/Gross profit/);
}
