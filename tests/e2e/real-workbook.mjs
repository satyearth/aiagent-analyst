import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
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

  // 1. Homepage -> Data Source selection (/sources) -> Upload (/upload)
  await page.goto(base + "/");
  await page.getByRole("heading", { level: 1, name: "Make sense of your data.", exact: true }).waitFor();
  await captureStage(page, "homepage");
  await page.getByRole("link", { name: "Start Excel analysis", exact: true }).first().click();
  await page.waitForURL("**/sources");

  await page.getByRole("heading", { level: 1, name: "Choose your data source", exact: true }).waitFor();
  const sourcesText = await page.locator("main").innerText();
  assert.match(sourcesText, /Available[\s\S]*Microsoft Excel/);
  assert.match(sourcesText, /Coming Soon[\s\S]*CSV/);
  assert.match(sourcesText, /Coming Soon[\s\S]*MySQL/);
  await captureStage(page, "sources");

  await page.getByRole("link", { name: /Microsoft Excel/ }).click();
  await page.waitForURL("**/upload");

  // 5-stage horizontal bar check (no sidebar, no Beginner/Advanced toggle)
  assert.equal(await page.locator(".ws-side").count(), 0);
  const topNavText = await page.locator(".app-header").innerText();
  assert.match(topNavText, /Cleanlytics/);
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

  // 2. Upload Cleanlytics_Real_World_Test.xlsx -> Auto-opens Original Workbook (/preview) when tables are unambiguous (or confirms if prompted)
  const realBuf = await readFile("tests/fixtures/Cleanlytics_Real_World_Test.xlsx");
  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: "Cleanlytics_Real_World_Test.xlsx",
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
    assert.match(uploadText, /Cleanlytics_Real_World_Test\.xlsx/);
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
  await page.getByText(/Identical records/).waitFor({ timeout: 30000 });
  assert.equal(await page.getByText(/Enable enhanced local intelligence/i).count(), 0);
  const dupCheckbox = page.getByLabel("Remove extra copies");
  assert.equal(await dupCheckbox.isChecked(), false, "Duplicate removal must NOT be preselected");
  await dupCheckbox.check();

  const titleCaseBox = page.getByLabel("Standardize capitalization (Title Case)");
  if (await titleCaseBox.count()) {
    assert.equal(await titleCaseBox.first().isChecked(), false, "Category merge must NOT be preselected");
    for (let i = 0; i < await titleCaseBox.count(); i++) {
      await titleCaseBox.nth(i).check();
    }
  }

  const prodLink = page.getByLabel("Connect Sales ↔ Products");
  const custLink = page.getByLabel("Connect Sales ↔ Customers");
  assert.equal(await prodLink.isChecked(), false, "Sheet connection must NOT be preselected");
  await prodLink.check();
  await custLink.check();
  await captureStage(page, "clean");

  await page.getByRole("button", { name: /Review & Clean/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Apply Fixes & Open Cleaned Workbook", exact: true }).click();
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

  const dashText = await page.locator("main").innerText();
  assert.match(dashText, /Net sales\s+₹7,?99,098/);
  assert.match(dashText, /Gross profit\s+₹3,?24,603/);
  assert.match(dashText, /Orders\s+240\s+702 units sold/);
  assert.match(dashText, /Operating expenses\s+₹4,?08,450/);
  assert.match(dashText, /Operating result\s+−₹83,847/);
  assert.match(dashText, /Paid: 213, Pending: 27/);
  assert.match(dashText, /Top product by net sales: Office Chair \(₹2,?64,347\)/);
  assert.match(dashText, /Inventory snapshot \(12 products\): 358 total units on hand · 1 out of stock · 5 strictly below reorder level/);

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
  await page.getByRole("heading", { level: 1, name: "Your analysis is complete", exact: true }).waitFor();
  await page.locator(".rp-sheet").first().waitFor({ timeout: 20000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".ws-chart")].every(c => c.querySelector("svg")));
  const reportText = await page.locator("main").innerText();
  assert.match(reportText, /Executive summary/i);
  const expectedFigures = ["799098","324603","240","702","408450","−83847"];
  const reportFigures = await page.locator(".rp-kpi-value").allTextContents();
  assert.deepEqual(reportFigures.map(v=>v.replace(/[₹,\s]/g,"")),expectedFigures,
    "PDF preview KPIs must match all six answer-key values");
  assert.match(reportText, /Data overview & scope/i);
  assert.match(reportText, /Page 1 of /);
  await captureStage(page, "report");

  const [pdfDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download PDF Report", exact: true }).click(),
  ]);
  assert.match(pdfDl.suggestedFilename(), /-executive-report\.pdf$/);
  const pdfHead = (await readFile(await pdfDl.path())).subarray(0, 4).toString("utf8");
  assert.equal(pdfHead, "%PDF");
  if (process.env.REAL_WORKBOOK_SCREENSHOTS) await pdfDl.saveAs(join(process.env.REAL_WORKBOOK_SCREENSHOTS,"answer-key.pdf"));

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
  assert.match(origDl.suggestedFilename(), /Cleanlytics_Real_World_Test\.xlsx$/);
  assert.ok(realBuf.equals(await readFile(await origDl.path())), "Original download must match uploaded bytes");

  // 8. My Files & Settings
  await page.getByRole("link", { name: "My Files", exact: true }).click();
  await page.waitForURL("**/files");
  await page.getByRole("heading", { level: 1, name: "My Files", exact: true }).waitFor();
  const filesText = await page.locator("main").innerText();
  assert.match(filesText, /Cleanlytics_Real_World_Test\.xlsx/);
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

  console.log("Cleanlytics v2 Excel acceptance suite passed across Sources, Upload, Preview, Clean, Cleaned, Dashboard, Report, My Files, Settings, Answer Key metrics, live filters, exports, and responsive Light/Dark themes.");
}
