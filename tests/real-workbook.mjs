import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const beginner = (name) => (name === "home" ? "/workspace" : "/workspace/beginner/" + name);
const encoder = (v) => strToU8(v);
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
  for (const layout of [{ label: "desktop", w: 1440, h: 960 }, { label: "mobile", w: 390, h: 844 }]) {
    await page.setViewportSize({ width: layout.w, height: layout.h });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(t => {
        localStorage.setItem("cleanlytics.workspace.theme", t);
        document.querySelector(".ws")?.setAttribute("data-dark", String(t === "dark"));
      }, theme);
      await page.waitForFunction(() => [...document.querySelectorAll(".bn-page .ws-chart")].every(c => c.querySelector("svg")));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      assert.equal(overflow, false, `Horizontal overflow on ${name} (${layout.label}, ${theme})`);
      await page.screenshot({ path: join(dir, `${name}-${layout.label}-${theme}.png`), animations: "disabled" });
    }
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.evaluate(() => {
    localStorage.setItem("cleanlytics.workspace.theme", "light");
    document.querySelector(".ws")?.setAttribute("data-dark", "false");
  });
}

export async function verifyRealWorkbook(page, base) {
  await page.setViewportSize({ width: 1440, height: 960 });

  // 1. Verify simplified 5-link Beginner sidebar + minimal Home
  await page.goto(base + beginner("home"));
  await page.getByRole("heading", { level: 1, name: "Home", exact: true }).waitFor();
  assert.equal(await page.locator(".ws-side nav a").count(), 5);
  const navLabels = await page.locator(".ws-side nav a").allInnerTexts();
  assert.deepEqual(navLabels.map(s => s.trim()), ["Home", "My Projects", "New Analysis", "Ask Questions", "Settings"]);

  // 2. Screen 1 — Upload
  await page.getByRole("link", { name: "New Analysis", exact: true }).first().click();
  await page.waitForURL("**/beginner/upload");
  await page.getByRole("heading", { level: 1, name: "What would you like to analyze?", exact: true }).waitFor();
  await captureStage(page, "screen1-upload");

  const realBuf = await readFile("tests/fixtures/Cleanlytics_Real_World_Test.xlsx");
  await page.getByLabel("Data files").setInputFiles({
    name: "Cleanlytics_Real_World_Test.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: realBuf,
  });

  // 3. Screen 2 — Understand & Choose Goal
  await page.getByRole("heading", { level: 1, name: "Your workbook is ready.", exact: true }).waitFor({ timeout: 30000 });
  const understandText = await page.locator("main").innerText();
  assert.match(understandText, /Cleanlytics_Real_World_Test\.xlsx/);
  assert.match(understandText, /5 primary tables ready · 341 total records/);
  assert.match(understandText, /Sales\s+241 records · 9 columns/);
  assert.match(understandText, /Customers\s+40 records · 6 columns/);
  assert.match(understandText, /Products\s+12 records · 5 columns/);
  assert.match(understandText, /Expenses\s+36 records · 5 columns/);
  assert.match(understandText, /Inventory\s+12 records · 5 columns/);
  await captureStage(page, "screen2-understand");

  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // 4. Screen 3 — Review Improvements
  await page.getByRole("heading", { level: 1, name: "Review improvements", exact: true }).waitFor({ timeout: 45000 });
  const reviewText = await page.locator("main").innerText();
  assert.doesNotMatch(reviewText, /239/);
  assert.match(reviewText, /Sales: 1 duplicate row/);
  assert.match(reviewText, /Order Date/);
  assert.match(reviewText, /Connect Sales ↔ Products/);
  assert.match(reviewText, /Connect Sales ↔ Customers/);
  assert.match(reviewText, /Expenses is an independent transaction table/);

  // Optional missing field in Customers must NOT be pre-checked
  const missingBox = page.getByLabel(/Customers \(Preferred Contact\): Blank cells/);
  assert.equal(await missingBox.isChecked(), false);
  await captureStage(page, "screen3-review");

  await page.getByRole("button", { name: "Review and apply selected improvements", exact: true }).click();

  // 5. Screen 4 — Results (Overview Tab)
  await page.waitForURL("**/beginner/insights", { timeout: 60000 });
  await page.getByRole("heading", { level: 1, name: "Your Results", exact: true }).waitFor();
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  await page.waitForFunction(() => [...document.querySelectorAll(".bn-page .ws-chart")].every(c => c.querySelector("svg")));

  const overviewText = await page.locator("main").innerText();
  assert.match(overviewText, /Net sales\s+₹7,?99,098/);
  assert.match(overviewText, /Gross profit\s+₹3,?24,603/);
  assert.match(overviewText, /Orders\s+240\s+702 units sold/);
  assert.match(overviewText, /Operating expenses\s+₹4,?08,450/);
  assert.match(overviewText, /Operating result\s+−₹83,847/);
  assert.match(overviewText, /Paid: 213, Pending: 27/);
  assert.match(overviewText, /Top product by net sales: Office Chair \(₹2,?64,347\)/);
  assert.match(overviewText, /Inventory snapshot \(12 products\): 358 total units on hand · 1 out of stock · 5 strictly below reorder level/);

  // Verify Chart tables match Answer Key numbers accurately
  const detailsToggles = page.locator("details summary", { hasText: "Customize & view values" });
  const chartCount = await detailsToggles.count();
  assert.ok(chartCount >= 5, `Expected at least 5 business charts, got ${chartCount}`);
  for (let i = 0; i < chartCount; i++) await detailsToggles.nth(i).click();
  const fullOverviewWithValues = await page.locator("main").innerText();
  assert.match(fullOverviewWithValues, /2026-01\s+92896/);
  assert.match(fullOverviewWithValues, /2026-06\s+135637/);
  assert.match(fullOverviewWithValues, /Home & Office\s+381536/);
  assert.match(fullOverviewWithValues, /Electronics\s+294261/);
  assert.match(fullOverviewWithValues, /Lifestyle\s+81984/);
  assert.match(fullOverviewWithValues, /Stationery\s+41317/);
  assert.match(fullOverviewWithValues, /Store\s+278411/);
  assert.match(fullOverviewWithValues, /Wholesale\s+275856/);
  assert.match(fullOverviewWithValues, /Online\s+244831/);
  for (let i = 0; i < chartCount; i++) await detailsToggles.nth(i).click();
  await captureStage(page, "screen4-overview");

  // 6. Tab 2 — Cleaned Data (formatted dates, unformatted IDs, blank — instead of NULL, workbook sheet tabs)
  await page.getByRole("tab", { name: "Cleaned Data", exact: true }).click();
  await page.locator(".bn-sheet-grid td").first().waitFor();
  const salesGridText = await page.locator(".bn-sheet-grid").innerText();
  assert.match(salesGridText, /2026-01-01/);
  assert.doesNotMatch(salesGridText, /T00:00:00\.000Z|\bNULL\b/);

  // Original version retains 241 records before cleaning
  await page.getByRole("button", { name: "View original table", exact: true }).click();
  await page.getByText(/241 records · 9 columns/).waitFor();
  await page.getByRole("button", { name: "View cleaned version", exact: true }).click();
  await page.getByText(/240 records · 9 columns/).waitFor();
  await captureStage(page, "screen4-data");

  // 7. Tab 3 — Dashboard
  await page.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Create dashboard", exact: true }).click();
  await page.getByText("Dashboard saved.", { exact: true }).waitFor();
  const [dashPdf] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download summary PDF", exact: true }).click(),
  ]);
  assert.match(dashPdf.suggestedFilename(), /\.pdf$/);
  await captureStage(page, "screen4-dashboard");

  // 8. Tab 4 — Report & Multi-sheet Cleaned Excel export
  await page.getByRole("tab", { name: "Report", exact: true }).click();
  await page.getByRole("button", { name: "Create report", exact: true }).click();
  await page.getByText("Report saved.", { exact: true }).waitFor();
  const [repPdf] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download PDF", exact: true }).first().click(),
  ]);
  assert.match(repPdf.suggestedFilename(), /\.pdf$/);

  const [excelDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Excel", exact: true }).click(),
  ]);
  const archive = unzipSync(new Uint8Array(await readFile(await excelDl.path())));
  const wbXml = strFromU8(archive["xl/workbook.xml"]);
  for (const s of ["Sales", "Customers", "Products", "Expenses", "Inventory"]) {
    assert.ok(wbXml.includes(`name="${s}"`), `Missing sheet ${s} in exported Excel workbook`);
  }
  assert.equal((strFromU8(archive["xl/worksheets/sheet1.xml"]).match(/<row\b/g) ?? []).length, 241); // 1 header + 240 cleaned rows
  await captureStage(page, "screen4-report");

  // 9. Reload persistence + My Projects workbook grouping + Ask Questions
  await page.reload();
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  assert.match(await page.locator("main").innerText(), /Net sales\s+₹7,?99,098/);

  await page.getByRole("link", { name: "My Projects", exact: true }).click();
  await page.waitForURL("**/beginner/projects");
  const projText = await page.locator("main").innerText();
  assert.match(projText, /Cleanlytics_Real_World_Test\.xlsx/);
  assert.match(projText, /5 tables/);
  assert.doesNotMatch(projText, /\bOPFS\b|\brows × \d+ cols\b|\bB\b/);

  await page.getByRole("link", { name: "Ask Questions", exact: true }).click();
  await page.waitForURL("**/beginner/questions");
  await page.getByRole("textbox", { name: "Question" }).fill("What is net sales and gross profit?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.getByText(/Net sales is ₹7,?99,098/).waitFor();

  // 10. Clean unambiguous workbook skips Screen 3 cleanly (minimum 2 user actions: upload -> Continue -> Results)
  const cleanXlsx = makeXlsx([
    ["Budget", [
      ["Category", "Department", "Amount (USD)", "Quarter"],
      ["Travel", "Sales", 1200, "Q1"],
      ["Software", "Engineering", 3400, "Q1"],
      ["Marketing", "Growth", 2200, "Q2"],
    ]],
  ]);
  await page.goto(base + beginner("upload"));
  await page.getByLabel("Data files").setInputFiles({
    name: "Clean_Team_Budget.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: cleanXlsx,
  });
  await page.getByRole("heading", { level: 1, name: "Your workbook is ready.", exact: true }).waitFor();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL("**/beginner/insights", { timeout: 30000 });
  await page.getByRole("heading", { level: 1, name: "Your Results", exact: true }).waitFor();

  // 11. Advanced mode compatibility + Homepage preserved
  await page.getByRole("button", { name: "Switch to Advanced mode", exact: true }).click();
  await page.waitForURL("**/workspace/analytics");
  await page.getByRole("button", { name: "Switch to Beginner mode", exact: true }).click();
  await page.goto(base + "/");
  await page.getByRole("link", { name: /Open Workspace|Launch Workspace/i }).first().waitFor();

  console.log("Real-world workbook (Cleanlytics_Real_World_Test.xlsx), exact Answer Key metrics, 4-screen flow, 5-link sidebar, reload persistence, exports, and clean auto-skip passed.");
}
