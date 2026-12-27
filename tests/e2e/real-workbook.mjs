import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const encoder = v => strToU8(v);
const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";

function makeXlsx(sheets) {
  const entries = {};
  for (const [i, [, rows]] of sheets.entries()) {
    const xml = rows.map((row, r) => `<row r="${r + 1}">${row.map((val, c) => {
      if (val == null || val === "") return "";
      const addr = String.fromCharCode(65 + c) + (r + 1);
      return typeof val === "number"
        ? `<c r="${addr}"><v>${val}</v></c>`
        : `<c r="${addr}" t="inlineStr"><is><t xml:space="preserve">${val}</t></is></c>`;
    }).join("")}</row>`).join("");
    entries[`xl/worksheets/sheet${i + 1}.xml`] = encoder(`<worksheet xmlns="${main}"><sheetData>${xml}</sheetData></worksheet>`);
  }
  return Buffer.from(zipSync({
    ...entries,
    "[Content_Types].xml": encoder(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": encoder(`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": encoder(`<workbook xmlns="${main}" xmlns:r="${doc}"><sheets>${sheets.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": encoder(`<Relationships xmlns="${pkg}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${doc}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
  }));
}

async function captureStage(page, name) {
  const dir = process.env.REAL_WORKBOOK_SCREENSHOTS;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  for (const layout of [
    { label: "desktop", w: 1440, h: 960 },
    { label: "tablet", w: 768, h: 1024 },
    { label: "mobile", w: 390, h: 844 },
  ]) {
    await page.setViewportSize({ width: layout.w, height: layout.h });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(t => {
        localStorage.setItem("cleanlytics.workspace.theme", t);
        window.dispatchEvent(new Event("cleanlytics.workspace.theme"));
        document.querySelector(".ws, .site")?.setAttribute("data-dark", String(t === "dark"));
      }, theme);
      await page.waitForFunction(() => [...document.querySelectorAll(".ws-chart")].every(c => c.querySelector("svg")));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      assert.equal(overflow, false, `Horizontal overflow on ${name} (${layout.label}, ${theme})`);
      await page.screenshot({ path: join(dir, `${name}-${layout.label}-${theme}.png`), animations: "disabled" });
    }
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.evaluate(() => {
    localStorage.setItem("cleanlytics.workspace.theme", "light");
    window.dispatchEvent(new Event("cleanlytics.workspace.theme"));
  });
}

export async function verifyRealWorkbook(page, base) {
  await page.setViewportSize({ width: 1440, height: 960 });

  // 1. Homepage -> Upload -> Data Source selection (/sources) -> Upload (/upload)
  await page.goto(base + "/");
  await page.getByRole("heading", { level: 1, name: "What would you like to analyze?", exact: true }).waitFor();
  await captureStage(page, "homepage");
  await page.getByRole("link", { name: "Open Excel workspace", exact: true }).first().click();
  await page.waitForURL("**/upload");
  await page.getByRole("link",{name:"All data sources"}).click();
  await page.waitForURL("**/sources");

  await page.getByRole("heading", { level: 1, name: "Choose your data source", exact: true }).waitFor();
  const sourcesText = await page.locator("main").innerText();
  assert.match(sourcesText, /Available[\s\S]*Microsoft Excel/);
  assert.match(sourcesText, /Local files[\s\S]*CSV/);
  assert.equal(await page.getByRole("link",{name:/Local files/}).getAttribute("href"),"/");
  await captureStage(page, "sources");

  await page.getByRole("link", { name: /Microsoft Excel/ }).click();
  await page.waitForURL("**/upload");

  // 5-stage horizontal bar check (no sidebar, no Beginner/Advanced toggle)
  assert.equal(await page.locator(".ws-side").count(), 0);
  const topNavText = await page.locator(".app-header").innerText();
  assert.match(topNavText, /Analyst/);
  assert.match(await page.title(), /Analyst/);
  assert.match(topNavText, /My Files/);
  assert.match(topNavText, /Settings/);
  const stageText = await page.locator(".app-stage-strip").innerText();
  assert.match(stageText, /Upload[\s\S]*Preview[\s\S]*Clean[\s\S]*Dashboard[\s\S]*Report/);

  // Obsolete routes removed; /workspace redirects cleanly to /upload
  const oldSqlResp = await page.goto(base + "/workspace/sql-editor");
  assert.equal(oldSqlResp.status(), 404);
  await page.goto(base + "/workspace");
  await page.waitForURL("**/upload");

  // Reject unsupported / CSV formats cleanly without fallback
  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from('[{"a":1}]'),
  });
  await page.getByRole("alert").filter({ hasText: /Unsupported file format|Microsoft Excel \(\.xlsx\) workbook/ }).waitFor();

  await captureStage(page, "upload");

  // 2. Upload AnalysisLab_Real_World_Test.xlsx -> Auto-opens Original Workbook (/preview) when tables are unambiguous (or confirms if prompted)
  const realBuf = await readFile("tests/fixtures/AnalysisLab_Real_World_Test.xlsx");
  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: "AnalysisLab_Real_World_Test.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: realBuf,
  });

  await page.waitForFunction(
    () => location.pathname === "/preview" || [...document.querySelectorAll("button")].some(b => b.textContent?.trim() === "Open Original Workbook"),
    { timeout: 30000 },
  );
  const confirmOpenBtn = page.getByRole("button", { name: "Open Original Workbook", exact: true });
  if (await confirmOpenBtn.count()) {
    const uploadText = await page.locator("main").innerText();
    assert.match(uploadText, /AnalysisLab_Real_World_Test\.xlsx/);
    assert.match(uploadText, /5 tables selected · 341 total rows/);
    await confirmOpenBtn.click();
  }
  await page.waitForURL("**/preview", { timeout: 30000 });

  // 3. Original Workbook (/preview) full-viewport grid + bottom sheet tabs + range selection
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  await page.locator(".wb-bottom-bar").waitFor();
  assert.match(await page.locator(".wb-ribbon").innerText(), /241 rows × 9 columns/);
  assert.match(await page.locator(".ss-table").innerText(), /O0001/);
  await captureStage(page, "preview-original");

  await page.getByRole("link", { name: "Clean workbook", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });

  // 4. Integrated Smart Cleaning (/clean) across worksheets + optional Local AI toggle disclosure
  await page.getByText("Inspect examples & choose fixes",{exact:true}).click();
  await page.getByText(/Identical records/).waitFor({ timeout: 30000 });
  assert.equal(await page.getByText(/Enable enhanced local intelligence/i).count(), 0);
  const dupCheckbox = page.getByLabel("Remove extra copies");
  assert.equal(await dupCheckbox.isChecked(), false, "Duplicate removal must NOT be preselected");
  await dupCheckbox.check();

  const categoryBoxes = page.getByLabel(/Standardize capitalization/);
  assert.ok(await categoryBoxes.count(), "Expected category variants on the Sales sheet");
  for (const box of await categoryBoxes.all()) {
    assert.equal(await box.isChecked(), false, "Category merge must NOT be preselected");
    await box.check();
  }

  const prodLink = page.getByLabel("Connect Sales ↔ Products");
  const custLink = page.getByLabel("Connect Sales ↔ Customers");
  assert.equal(await prodLink.isChecked(), false, "Sheet connection must NOT be preselected");
  await prodLink.check();
  await custLink.check();
  await captureStage(page, "clean");

  await page.getByRole("button", { name: /Review selection/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve & Clean", exact: true }).click();
  await page.waitForURL("**/cleaned", { timeout: 30000 });

  // 5. Cleaned Workbook (/cleaned) toggle + inline cell edit + reload + Undo back to 240 Answer Key rows
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  await page.locator(".wb-cleaned-bar").waitFor();
  const gridText = await page.locator(".ss-table").innerText();
  assert.match(gridText, /2026-01-01/);
  assert.doesNotMatch(gridText, /T00:00:00\.000Z|\bNULL\b/);
  assert.match(await page.locator(".wb-ribbon").innerText(), /240 rows × 9 columns/);

  await page.getByRole("button", { name: "Original", exact: true }).click();
  await page.getByText(/241 rows × 9 columns/).waitFor();
  await page.getByRole("button", { name: "Cleaned", exact: true }).click();
  await page.getByText(/240 rows × 9 columns/).waitFor();
  await captureStage(page, "cleaned");

  const firstEditableCell = page.locator(".ss-table tbody tr").first().locator("td").nth(3);
  await firstEditableCell.dblclick();
  const cellInput = page.locator(".ss-cell-input");
  await cellInput.fill("Channel_Test_Edit");
  await cellInput.press("Enter");
  await page.getByText(/Saved change to/).waitFor({ timeout: 20000 });
  await page.reload();
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /Channel_Test_Edit/);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector(".ss-table")?.textContent?.includes("Channel_Test_Edit"));

  await page.getByRole("link", { name: "Generate Dashboard", exact: true }).click();
  await page.waitForURL("**/dashboard");

  // 6. Intelligent Dashboard Showcase (/dashboard) + Answer Key Metrics + Live Filters + Persistence
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".ws-chart")].every(c => c.querySelector("svg")));

  const more = page.locator(".db-secondary summary");
  if(await more.count()) await more.click();
  const dashText = await page.locator("main").innerText();
  assert.match(dashText, /Net sales\s+₹7,?99,098/);
  assert.match(dashText, /Gross profit\s+₹3,?24,603/);
  assert.match(dashText, /Orders\s+240\s+702 units sold/);
  assert.match(dashText, /Operating expenses\s+₹4,?08,450/);
  assert.match(dashText, /Operating result\s+−₹83,847/);
  assert.match(dashText, /Paid: 213, Pending: 27/);
  assert.match(dashText, /Top product by net sales: Office Chair \(₹2,?64,347\)/);
  assert.match(dashText, /Inventory snapshot \(12 products\): 358 total units on hand · 1 out of stock · 5 strictly below reorder level/);

  const allCharts = page.getByRole("button",{name:"All charts"});
  if (await allCharts.count()) await allCharts.click();
  const detailsToggles = page.locator("details summary", { hasText: /Customize style/ });
  const chartCount = await detailsToggles.count();
  assert.ok(chartCount >= 5, `Expected at least 5 business charts, got ${chartCount}`);
  for (let i = 0; i < chartCount; i++) await detailsToggles.nth(i).click();
  const fullDashValues = await page.locator("main").innerText();
  assert.match(fullDashValues, /2026-01\s+92896/);
  assert.match(fullDashValues, /2026-06\s+135637/);
  assert.match(fullDashValues, /Home & Office\s+381536/);
  assert.match(fullDashValues, /Electronics\s+294261/);
  assert.match(fullDashValues, /Lifestyle\s+81984/);
  assert.match(fullDashValues, /Stationery\s+41317/);
  assert.match(fullDashValues, /Store\s+278411/);
  assert.match(fullDashValues, /Wholesale\s+275856/);
  assert.match(fullDashValues, /Online\s+244831/);
  for (let i = 0; i < chartCount; i++) await detailsToggles.nth(i).click();

  await page.locator('[aria-label="Dashboard filters"]').getByLabel(/Channel/).selectOption("Online");
  await page.getByText(/₹2,?44,831/).first().waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Reset dashboard", exact: true }).click();
  await page.getByText(/₹7,?99,098/).first().waitFor({ timeout: 20000 });

  await page.locator(".bn-plots .db-actions summary").first().click();
  await page.getByRole("button", { name: /Hide / }).first().click();
  await page.getByRole("button", { name: /Show hidden charts \(1\)/ }).waitFor();
  await page.reload();
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: /Show hidden charts \(1\)/ }).waitFor();
  await page.getByRole("button", { name: "Reset dashboard", exact: true }).click();
  await captureStage(page, "dashboard");

  // 7. Prepare PDF Report (/report) -> Paginated Preview + Real PDF/XLSX/Original Downloads + Start new analysis
  await page.getByRole("link", { name: "Prepare PDF Report", exact: true }).click();
  await page.waitForURL("**/report", { timeout: 30000 });
  await page.getByRole("heading", { level: 1, name: "Executive report", exact: true }).waitFor();
  await page.locator(".rp-sheet").first().waitFor({ timeout: 20000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".ws-chart")].every(c => c.querySelector("svg")));
  const reportText = await page.locator("main").innerText();
  assert.match(reportText, /Executive summary/i);
  const expectedFigures = ["799098","324603","240","702","474495","408450","−83847","358","1"];
  const reportFigures = await page.locator(".rp-kpi-value").allTextContents();
  const values = reportFigures.map(v=>v.replace(/[₹,\s]/g,""));
  for (const expected of expectedFigures) assert.ok(values.includes(expected), "Missing report KPI "+expected);
  assert.match(reportText, /Data overview & scope/i);
  assert.match(reportText, /Section 1 of /);
  await captureStage(page, "report");

  const [pdfDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download PDF Report", exact: true }).click(),
  ]);
  assert.match(pdfDl.suggestedFilename(), /-executive-report\.pdf$/);
  const pdfText = (await readFile(await pdfDl.path())).toString("latin1");
  assert.match(pdfText, /^%PDF/);
  assert.match(pdfText, /ANALYST/);
  assert.doesNotMatch(pdfText, /ANALYSISLAB · EXECUTIVE/);
  if (process.env.REAL_WORKBOOK_SCREENSHOTS) await pdfDl.saveAs(join(process.env.REAL_WORKBOOK_SCREENSHOTS,"answer-key.pdf"));

  const excel = page.getByText("Excel downloads",{exact:true});
  await excel.focus();
  await page.keyboard.press("Enter");
  const [excelDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download cleaned Excel", exact: true }).click(),
  ]);
  const archive = unzipSync(new Uint8Array(await readFile(await excelDl.path())));
  const wbXml = strFromU8(archive["xl/workbook.xml"]);
  for (const s of ["Sales", "Customers", "Products", "Expenses", "Inventory"]) {
    assert.ok(wbXml.includes(`name="${s}"`), `Missing sheet ${s} in exported Excel workbook`);
  }
  assert.equal((strFromU8(archive["xl/worksheets/sheet1.xml"]).match(/<row\b/g) ?? []).length, 241);

  const [origDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download original workbook", exact: true }).click(),
  ]);
  assert.match(origDl.suggestedFilename(), /AnalysisLab_Real_World_Test\.xlsx$/);
  assert.ok(realBuf.equals(await readFile(await origDl.path())), "Original download must match uploaded bytes");

  // 8. My Files & Settings
  await page.getByRole("link", { name: "My Files", exact: true }).click();
  await page.waitForURL("**/files");
  await page.getByRole("heading", { level: 1, name: "My Files", exact: true }).waitFor();
  const filesText = await page.locator("main").innerText();
  assert.match(filesText, /AnalysisLab_Real_World_Test\.xlsx/);
  assert.match(filesText, /5 sheets/);
  await captureStage(page, "my-files");

  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.waitForURL("**/settings");
  const settingsText = await page.locator("main").innerText();
  assert.match(settingsText, /Clear saved data/);
  assert.match(settingsText, /Enhanced local intelligence/i);
  await page.getByText(/Enable enhanced local intelligence/i).first().waitFor();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  assert.equal(await page.locator(".ws").getAttribute("data-dark"), "true");
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await captureStage(page, "settings");

  // 9. Clean single-sheet workbook fast-path (no issues)
  const cleanXlsx = makeXlsx([
    ["Budget", [
      ["Category", "Department", "Amount USD", "Quarter"],
      ["Travel", "Sales", 1200, "Q1"],
      ["Software", "Engineering", 3400, "Q1"],
      ["Marketing", "Growth", 2200, "Q2"],
    ]],
  ]);
  await page.goto(base + "/upload");
  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: "Clean_Team_Budget.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: cleanXlsx,
  });
  await page.waitForURL("**/preview", { timeout: 30000 });
  await page.getByRole("link", { name: "Clean workbook", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });
  await page.getByText(/Your workbook looks clean/i).waitFor({ timeout: 20000 });

  console.log("Analyst Excel acceptance suite passed across Sources, Upload, Preview, Clean, Cleaned, Dashboard, Report, My Files, Settings, Answer Key metrics, live filters, exports, and responsive Light/Dark themes.");
}

export async function verifyMessyWorkbook(page, base) {
  page.setDefaultTimeout(60000);
  const expected = JSON.parse(await readFile("tests/fixtures/messy-500.expected.json","utf8"));
  const file = "tests/fixtures/AnalysisLab_Messy_500.xlsx";
  const btn = name=>page.getByRole("button",{name,exact:true});
  const dialog = page.getByRole("dialog");
  const approve = async () => {
    await dialog.getByRole("button",{name:/Approve & Clean/}).click();
    await page.waitForURL("**/cleaned");
    await page.locator(".wb-cleaned-bar").waitFor();
  };
  const download = async name=>{
    const [dl] = await Promise.all([page.waitForEvent("download"),btn(name).click()]);
    return readFile(await dl.path());
  };
  await page.goto(base+"/upload");
  await page.getByLabel("Choose Excel workbook").setInputFiles(file);
  await page.waitForFunction(()=>location.pathname==="/preview" || document.querySelector("main")?.innerText.includes("Open Original Workbook"));
  if (!page.url().endsWith("/preview")) await btn("Open Original Workbook").click();
  await page.getByRole("link",{name:"Clean workbook",exact:true}).click();
  await page.getByText("Inspect examples & choose fixes",{exact:true}).click();
  await btn("Select verified fixes & links").click();
  assert.equal(await page.locator(".sc-panel input:checked").count(),10);
  assert.equal(await page.locator(".sc-issue details input:checked").count(),0);
  assert.match(await page.locator(".sc-panel").innerText(),/499 of 500 Sales rows match Customers/);
  await btn("Review selection (10)").first().click();
  const plan = await dialog.innerText();
  assert.match(plan,/500 → 492 rows/);
  assert.match(plan,/Sales formula mismatches\s+0 → 0/);
  assert.match(plan,/5,650,707 → 5,574,086/);
  assert.match(plan,/Connect Sales ↔ Customers.*Sales ↔ Products.*Inventory ↔ Products/s);
  await approve();
  assert.match(await page.locator(".wb-cleaned-bar").innerText(),/65 edits · 8 rows removed/);
  const readSales = async()=>{
    const sheets = unzipSync(await download("Download cleaned Excel"));
    const xml = strFromU8(sheets["xl/worksheets/sheet1.xml"]);
    return exportedRows(xml);
  };
  const sales=await readSales();
  assert.equal(sales.length,492);
  assert.equal(new Set(sales.map(r=>r.A)).size,492);
  assert.equal(Math.max(...sales.map(r=>Number(r.E))),45);
  assert.equal(sales.filter(r=>!r.J).length,7);
  assert.equal(sales.filter(r=>!r.K).length,5);
  assert.equal(Number(sales.find(r=>r.A==="O0065").H),96000);
  assert.equal(Number(sales.find(r=>r.A==="O0181").H),2280);
  for (const r of sales) {
    assert.equal(Number(r.E)*Number(r.F)-Number(r.G),Number(r.H),r.A);
    assert.match(r.B,/^2025-\d\d-\d\d/);
  }
  await page.goto(base+"/dashboard");
  await page.locator(".bn-metrics").waitFor();
  const fields = {"Net sales":"net","Orders":"records","Units sold":"units","Gross sales":"gross","Discounts":"discount",
    "Gross profit":"profit","COGS":"cost","Operating expenses":"expenses","Operating result":"result","Stock quantity":"stock","Out-of-stock products":"zero"};
  const figures = async selector=>page.locator(selector).evaluateAll(cards=>Object.fromEntries(cards.map(card=>[
    card.querySelector("span").textContent,card.querySelector("strong").textContent])));
  const numeric = value=>Number(value?.replace(/[₹,\s]/g,""));
  const dashboard = await figures(".db-kpi-cell");
  for (const [title,key] of Object.entries(fields)) assert.equal(numeric(dashboard[title]),expected.totals[key],title+JSON.stringify(dashboard));
  await btn("All charts").click();
  for (const toggle of await page.locator(".bn-plots summary").filter({hasText:"Customize style"}).all()) await toggle.click();
  const pairs=await page.locator(".bn-plots details[open] tbody tr").evaluateAll(rows=>rows.map(r=>Array.from(r.querySelectorAll("td"),c=>c.textContent)));
  const top = group=>Object.fromEntries(Object.entries(group).sort((a,b)=>b[1]-a[1]).slice(0,10));
  for (const group of [expected.months,expected.categories,expected.regions,expected.channels,expected.expenses,top(expected.products),top(expected.customers)]) {
    for (const [label,value] of Object.entries(group)) assert.ok(pairs.some(([k,v])=>(k===label||k.endsWith(" · "+label)) && numeric(v)===value),"Missing pivot "+label+" "+value);
  }
  const filters=page.locator('[aria-label="Dashboard filters"]');
  await filters.getByLabel(/Channel/).selectOption("Online");
  await page.waitForFunction(value=>Number(document.querySelector(".db-kpi-val")?.textContent.replace(/[₹,\s]/g,""))===value,expected.channels.Online);
  assert.equal((await figures(".db-kpi-cell"))["Operating result"],undefined);
  await btn("Reset dashboard").click();
  await page.getByText(dashboard["Net sales"],{exact:true}).first().waitFor();
  await page.getByRole("link",{name:"Prepare PDF Report"}).click();
  await page.locator(".rp-kpi-card").first().waitFor();
  assert.deepEqual(await figures(".rp-kpi-card"),dashboard);
  const pdf=(await download("Download PDF Report")).toString("latin1");
  for (const value of Object.values(dashboard)) assert.ok(pdf.includes("("+value.replace("₹","INR ")+")"),"Missing PDF figure "+value);
  await page.getByText("Excel downloads",{exact:true}).click();
  assert.ok((await download("Download original workbook")).equals(await readFile(file)));

  // An override must show financial consequences, support cancel and remain reversible.
  await page.goto(base+"/clean");
  await page.getByText("Inspect examples & choose fixes",{exact:true}).click();
  for (const label of ["Remove rows missing Salesperson","Cap Sales Amount (INR) at statistical bounds"]) {
    const box=page.getByLabel(label,{exact:true});
    await box.locator("xpath=ancestor::details[1]/summary").click();
    await box.check();
  }
  const review=page.getByRole("button",{name:/Review selection/}).first();
  await review.click();
  assert.match(await dialog.innerText(),/Warning[\s\S]*492 → 487 rows[\s\S]*5,574,086 → 3,801,873/);
  await dialog.getByRole("button",{name:"Cancel"}).click();
  await review.click();
  await approve();
  await page.getByRole("button",{name:/History \(/}).click();
  await page.getByText("Applied steps",{exact:true}).click();
  assert.match(await page.getByRole("region",{name:"Cleaning history"}).innerText(),/Cap outliers \(IQR\).*Sales Amount/);
  const altered=await readSales();
  assert.equal(altered.length,487);
  assert.equal(Number(altered.find(r=>r.A==="O0065").H),24550);
  assert.equal(altered.reduce((sum,r)=>sum+Number(r.H),0),3801873);
  await btn("Undo").click();
  await page.locator(".wb-cleaned-bar").filter({hasText:"8 rows removed"}).waitFor();
  assert.deepEqual(await readSales(),sales);
}

// The supplied key is the test oracle. The application never reads these files.
function exportedRows(xml) {
  return [...xml.matchAll(/<row\b[^>]*>(.*?)<\/row>/gs)].slice(1).map(m=>Object.fromEntries(
    [...m[1].matchAll(/<c r="([A-Z]+)\d+"[^>]*>.*?(?:<v>|<t[^>]*>)([^<]*)</gs)].map(c=>[c[1],c[2]])));
}

export async function verifyExcelSuite(chromium, launchOpts, base, subset) {
  const {mkdtemp, rm} = await import("node:fs/promises");
  const source=await readFile("tests/fixtures/AnalysisLab_7_Answer_Key.txt","utf8");
  const skip = process.env.SKIP_CLEAN === "1";
  const cases=source.split(/^(?=0\d_.*\.xlsx)/m).slice(1);
  assert.equal(cases.length,7);
  const metrics={
    sales_records:"Sales records",total_units:"Units sold",recorded_sales:"Recorded sales",average_sale_per_record:"Average per record",
    distinct_orders:"Orders",units_sold:"Units sold",gross_sales_INR:"Gross sales",discounts_INR:"Discounts",net_sales_INR:"Net sales",
    COGS_INR:"COGS",gross_profit_INR:"Gross profit",operating_expenses_INR:"Operating expenses",operating_result_INR:"Operating result",
    inventory_units:"Stock quantity",out_of_stock_products:"Out-of-stock products",below_reorder_level:"Below reorder level",
    employee_count:"Employees",active_employees:"Active employees",attendance_records:"Attendance records",present_records:"Present",
    absent_records:"Absent",leave_records:"Leave",hours_worked:"Hours worked",present_share_pct_all_records:"Present share",
    payroll_records:"Payroll records",total_payroll_INR:"Total payroll",
    transaction_records:"Transactions",total_income_INR:"Income",total_expenses_INR:"Expenses",net_cash_flow_INR:"Net cash flow",
    total_expense_budget_INR:"Expense budget",expense_budget_minus_actual_INR:"Budget remaining",
    result_records:"Result records",students:"Students",subjects:"Subjects",missing_marks:"Missing marks",graded_results:"Graded results",
    total_marks:"Total marks",mean_score_graded:"Mean score",passed_subject_results:"Passed results",failed_subject_results:"Failed results",
    pass_rate_pct_graded_results:"Subject pass rate",unique_invoices:"Invoices",sales_INR:"Recorded sales",units:"Units sold",
    snapshot_records:"Snapshot records",products:"Products",latest_stock_units:"Stock units",latest_inventory_cost_value_INR:"Inventory cost",
    latest_out_of_stock_products:"Out of stock",latest_below_reorder_level:"Below reorder level",support_ticket_records:"Support tickets",open_tickets:"Open tickets",closed_tickets:"Closed tickets"
  };
  const number=s=>Number(String(s).replace(/[₹,%\s]/g,"").replace("−","-"));
  const failures=[];
  for(const [index,part] of cases.entries()){
    const id=String(index+1);
    if(subset && !subset.includes(id)) continue;
    const name=part.split(/\r?\n/)[0];
    const key=Object.fromEntries([...part.matchAll(/^  (\w+): (.+)$/gm)].map(([,k,v])=>[k,JSON.parse(v)]));
    const sizes=Array.from(part.match(/^Primary table rows: (.+)$/m)[1].matchAll(/: (\d+)/g),m=>Number(m[1]));
    if(key.latest_snapshot_date)sizes.splice(2,0,2);
    const folder=await mkdtemp(join(tmpdir(),"analyst-acceptance-"));
    const external=[];
    let context,page;
    async function open(path){
      context=await chromium.launchPersistentContext(folder,{...launchOpts,serviceWorkers:"block",viewport:{width:1440,height:960}});
      await context.route("**/*",r=>{
        if(new URL(r.request().url()).origin===new URL(base).origin)return r.continue();
        external.push(new URL(r.request().url()).origin);return r.abort();
      });
      page=await context.newPage();
      page.setDefaultTimeout(45000);
      await page.goto(base+path);
    }
    const click=name=>page.getByRole("button",{name,exact:typeof name==="string"}).first().click();
    const figures=selector=>page.locator(selector).evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[n.querySelector("span").textContent,n.querySelector("strong").textContent])));
    const download=async name=>{
      const [dl]=await Promise.all([page.waitForEvent("download"),click(name)]);
      return readFile(await dl.path());
    };
    try {
      await open("/upload");
      await page.getByLabel("Choose Excel workbook").setInputFiles(join("tests/fixtures",name));
      await page.waitForFunction(()=>location.pathname==="/preview"||document.querySelector("main")?.innerText.includes("Open Original Workbook"));
      let actions=1;
      if(!page.url().endsWith("/preview")){await click("Open Original Workbook");actions++;}
      await page.locator(".ss-table").waitFor();
      const tabs=page.locator(".wb-tab-strip .wb-tab");
      if(sizes.length>1)assert.deepEqual((await tabs.locator(".wb-tab-count").allTextContents()).map(number),sizes);
      if(sizes.length>1)await tabs.last().click();
      await page.getByRole("link",{name:"Clean workbook",exact:true}).click();actions++;
      await page.locator(".sc-panel-sub").filter({hasNotText:"Scanning"}).waitFor();
      const panel=page.locator(".sc-panel");
      assert.doesNotMatch(await panel.innerText(),/Cap outliers|Remove rows missing|imputation|IQR/);
      if(process.env.REAL_WORKBOOK_SCREENSHOTS && [2,3].includes(index+1))await captureStage(page,"review-"+id);
      if(skip){
        await panel.getByRole("link",{name:/^Skip$|^Skip cleaning$|^Continue/}).first().click();actions++;
      }else if(await panel.locator(".sc-custom button").first().isEnabled()){
        await panel.locator(".sc-custom > summary").click();
        if(key.net_cash_flow_INR) {
          const optional = panel.getByLabel(/Standardize capitalization/).first();
          assert.equal(await optional.isChecked(), false);
        }
        await click("Select verified fixes & links");
        await panel.getByRole("button",{name:/Review selection/}).click();
        const approval = page.getByRole("dialog");
        const review=await approval.innerText();
        if (key.net_sales_INR) {
          assert.match(review, /8 rows will be removed/);
          assert.match(review, /1 unmatched row stays in totals/);
          assert.match(review, /12,713,690 → 12,543,720/);
          await captureStage(page, "approval-" + id);
          await page.keyboard.press("Escape");
          await approval.waitFor({state:"hidden"});
          await panel.getByRole("button",{name:/Review selection/}).click();
          await approval.getByText("6 proposed fixes").click();
          assert.match(await approval.innerText(), /Remove extra copies/);
        }
        if(key.net_sales_INR)assert.match(review,/68 cell edits · 500 → 492 rows/);
        if(key.hours_worked)assert.match(review,/15 cell edits · 500 → 500 rows/);
        if(key.net_cash_flow_INR)assert.match(review,/30 cell edits · 500 → 500 rows/);
        assert.doesNotMatch(review,/Remove rows missing|Cap .*statistical/);
        await click("Approve & Clean");actions+=2;
      }else{
        assert.ok(!key.net_sales_INR && !key.hours_worked && !key.net_cash_flow_INR && !key.graded_results && !key.snapshot_records);
        await panel.getByRole("link",{name:/Continue/}).first().click();actions++;
      }
      await page.waitForURL("**/cleaned");
      await page.locator(".ss-table").waitFor();
      if(sizes.length>1)await tabs.last().click();
      await page.getByRole("link",{name:/Generate Dashboard/}).click();actions++;
      await page.locator(".bn-metrics").waitFor();
      const dash=await figures(".db-kpi-cell");
      const text=await page.locator("main").innerText();
      if(key.distinct_orders){
        assert.match(text,new RegExp(key.sales_records+" sales records"));
        assert.ok(text.includes(key.below_reorder_level+" strictly below reorder level"));
        assert.ok(text.includes(key.unmatched_customer_rows+" order"));
      }
      if(key.unique_invoices){
        assert.ok(text.includes(key.unique_transaction_rows+" sales records"));
        assert.ok(text.includes("Counted once") && text.includes("Excluded helper"));
      }
      if(key.latest_snapshot_date)assert.ok(text.includes(key.latest_snapshot_date));
      if(key.recorded_sales)assert.doesNotMatch(text,/Gross profit|₹|Distinct orders/i);
      for(const [k,title] of Object.entries(metrics)){
        if(!(k in key) || (k==="sales_records" && key.distinct_orders))continue;
        assert.equal(number(dash[title]),key[k],title+" "+JSON.stringify(dash));
      }
      if(process.env.REAL_WORKBOOK_SCREENSHOTS)await captureStage(page,"overview-"+id);
      const all=page.getByRole("button",{name:"All charts"});
      if(await all.count())await all.click();
      const pairs=await page.locator(".bn-plots .bn-preview tbody tr").evaluateAll(rows=>rows.map(row=>Array.from(row.querySelectorAll("td"),td=>td.textContent)));
      for(const [keyName,group] of Object.entries(key))if(typeof group==="object"){
        for(const [label,value] of Object.entries(group))assert.ok(pairs.some(([x,y])=>(x===label||x.startsWith(label+"-"))&&number(y)===value),keyName+" "+label+" "+value);
      }
      const filter=page.locator('[aria-label="Dashboard filters"] select').last();
      const options=await filter.locator("option").allTextContents();
      assert.ok(options.length>1);
      await filter.selectOption({index:1});
      await page.waitForFunction(old=>[...document.querySelectorAll(".db-kpi-cell")].some(n=>n.querySelector("strong").textContent!==old[n.querySelector("span").textContent]),dash);
      const filtered=await figures(".db-kpi-cell");
      if(key.net_sales_INR){
        const channel=pairs.find(([x])=>x===options[1]);
        assert.ok(channel,"Channel must appear in the unfiltered chart");
        assert.equal(number(filtered["Net sales"]),number(channel[1]));
      }
      if(key.sales_by_category)assert.equal(number(filtered["Recorded sales"]),key.sales_by_category[options[1]]);
      if(key.monthly_income)assert.equal(number(filtered.Income),key.monthly_income[options[1]]);
      if(key.latest_stock_by_warehouse)assert.equal(number(filtered["Stock units"]),key.latest_stock_by_warehouse[options[1]]);
      if(key.mean_by_subject)assert.equal(number(filtered["Mean score"]),key.mean_by_subject[options[1]]);
      if(key.headcount_by_department)assert.equal(number(filtered.Employees),key.headcount_by_department[options[1]]);
      await page.reload();await page.locator(".bn-metrics").waitFor();
      assert.deepEqual(await figures(".db-kpi-cell"),filtered);
      await page.getByRole("link",{name:"Prepare PDF Report"}).click();
      await page.locator(".rp-kpi-card").first().waitFor();
      assert.deepEqual(await figures(".rp-kpi-card"),filtered);
      const filteredPdf = (await download("Download PDF Report")).toString("latin1");
      assert.ok(filteredPdf.includes(options[1]), "Missing filter in PDF: " + options[1]);
      for (const value of Object.values(filtered)) {
        assert.ok(filteredPdf.includes("(" + value.replace("₹","INR ").replace("−","-") + ")"), "Filtered PDF missing " + value);
      }
      if (key.net_sales_INR) {
        assert.equal(filtered["Below reorder level"], dash["Below reorder level"]);
        assert.equal(filtered["Operating result"], undefined);
      }
      await page.goto(base+"/dashboard");await click("Reset dashboard");
      await page.waitForFunction(old=>[...document.querySelectorAll(".db-kpi-cell")].length===Object.keys(old).length && [...document.querySelectorAll(".db-kpi-cell")].every(n=>n.querySelector("strong").textContent===old[n.querySelector("span").textContent]),dash);
      await page.getByRole("link",{name:"Prepare PDF Report"}).click();actions++;
      await page.locator(".rp-kpi-card").first().waitFor();
      assert.deepEqual(await figures(".rp-kpi-card"),dash);
      const chartCount = await page.locator(".rp-chart-box").count();
      assert.ok(chartCount <= 4);
      const expand = page.getByRole("checkbox", {name:/Include all .* charts/});
      if (await expand.count()) {
        await expand.check();
        assert.ok(await page.locator(".rp-chart-box").count() > chartCount);
        await expand.uncheck();
      }
      const pdf=await download("Download PDF Report");actions++;
      if (key.graded_results || key.latest_snapshot_date) {
        assert.equal(await page.locator(".rp-sheet").count(), 3);
        assert.equal(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length, 3);
        assert.ok(pdf.toString("latin1").includes("Data quality & limitations"));
      }
      assert.ok(pdf.length < 5_000_000, "Overview PDF should stay below 5 MB");
      for(const value of Object.values(dash))assert.ok(pdf.toString("latin1").includes("("+value.replace("₹","INR ").replace("−","-")+")"),"PDF missing "+value);
      if(process.env.REAL_WORKBOOK_SCREENSHOTS){
        const {writeFile}=await import("node:fs/promises");
        await writeFile(join(process.env.REAL_WORKBOOK_SCREENSHOTS,id+".pdf"),pdf);
      }
      await page.getByText("Excel downloads",{exact:true}).click();
      const archive=unzipSync(await download(/Download (cleaned Excel|unchanged data)/));
      if(!skip && key.distinct_orders)sizes[0]=key.sales_records;
      const sheets=[];
      for(const [i,size] of sizes.entries()){
        const xml=strFromU8(archive["xl/worksheets/sheet"+(i+1)+".xml"]);
        sheets.push(exportedRows(xml));
        assert.equal(sheets[i].length,size,"Exported rows "+name);
      }
      if(!skip){
        const [first,second,third,fourth]=sheets;
        const sum=(rows,col)=>rows.reduce((s,r)=>s+Number(r[col]),0);
        if(key.recorded_sales)assert.equal(sum(first,"H"),key.recorded_sales);
        if(key.net_sales_INR){
          assert.equal(sum(first,"H"),key.net_sales_INR);
          assert.equal(new Set(first.map(r=>r.A)).size,key.distinct_orders);
          assert.ok(first.every(r=>r.E*r.F-r.G===Number(r.H)));
          assert.equal(first.filter(r=>!r.J).length,7);
          assert.equal(first.filter(r=>!r.K).length,5);
          assert.equal(Math.max(...first.map(r=>Number(r.E))),45);
          assert.equal(first.filter(r=>r.C==="C999").length,key.unmatched_customer_rows);
        }
        if(key.hours_worked){
          assert.equal(sum(third,"D"),key.hours_worked);
          assert.equal(sum(fourth,"C")+sum(fourth,"D"),key.total_payroll_INR);
        }
        if(key.net_cash_flow_INR){
          assert.equal(sum(first.filter(r=>r.C==="Expense"),"E"),key.total_expenses_INR);
          assert.equal(sum(second,"C"),key.total_expense_budget_INR);
        }
        if(key.graded_results){
          const graded=first.filter(r=>r.D);
          assert.equal(graded.length,key.graded_results);
          assert.equal(sum(graded,"D"),key.total_marks);
        }
        if(key.unique_invoices)assert.equal(sum([...first,...second,...third],"G"),key.sales_INR);
        if(key.latest_snapshot_date){
          const latest=first.map(r=>r.B).sort().at(-1);
          assert.equal(sum(first.filter(r=>r.B===latest),"D"),key.latest_stock_units);
        }
      }
      assert.ok((await download("Download original workbook")).equals(await readFile(join("tests/fixtures",name))));
      await context.close();await open("/dashboard");await page.locator(".bn-metrics").waitFor();
      assert.deepEqual(await figures(".db-kpi-cell"),dash);
      assert.deepEqual(external,[]);
      console.log("PASS",skip?"unchanged":"reviewed",name,actions,"actions",Object.keys(dash).length,"KPIs, filters, PDF, Excel and restart");
    }catch(err){
      failures.push(name);console.error("FAIL",name,err.message.slice(0,490),err.stack.split("\n").find(line=>line.includes(".mjs:")));
      if(page && !page.isClosed())console.error((await page.locator("main").innerText({timeout:1000}).catch(()=>"")).slice(0,300));
    }finally{
      await context?.close();
      await rm(folder,{recursive:true,force:true,maxRetries:3});
    }
  }
  assert.deepEqual(failures,[]);
}
