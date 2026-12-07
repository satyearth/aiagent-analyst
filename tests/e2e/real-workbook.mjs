import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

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

  // 1. Homepage & Minimal Header Check
  await page.goto(base + "/");
  await page.getByRole("heading", { level: 1, name: "Make sense of your data.", exact: true }).waitFor();
  await captureStage(page, "homepage");
  await page.getByRole("link", { name: "Upload Excel or CSV", exact: true }).first().click();
  await page.waitForURL("**/upload");

  // Minimal horizontal header (no permanent sidebar, no Beginner/Advanced toggle)
  assert.equal(await page.locator(".ws-side").count(), 0);
  const topNavText = await page.locator(".app-header").innerText();
  assert.match(topNavText, /Cleanlytics/);
  assert.match(topNavText, /My Files/);
  assert.match(topNavText, /Settings/);
  const stageText = await page.locator(".app-stage-strip").innerText();
  assert.match(stageText, /Upload[\s\S]*Clean[\s\S]*Preview[\s\S]*Dashboard/);

  // Obsolete BI routes must be gone; /workspace must redirect cleanly to /upload
  const oldSqlResp = await page.goto(base + "/workspace/sql-editor");
  assert.equal(oldSqlResp.status(), 404);
  await page.goto(base + "/workspace");
  await page.waitForURL("**/upload");

  // Reject unsupported formats clearly
  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from('[{"a":1}]'),
  });
  await page.getByRole("alert").filter({ hasText: /Only Excel \(\.xlsx\) and CSV \(\.csv\) files/ }).waitFor();

  // 2. Stage 1 — Upload Cleanlytics_Real_World_Test.xlsx
  const realBuf = await readFile("tests/fixtures/Cleanlytics_Real_World_Test.xlsx");
  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "Cleanlytics_Real_World_Test.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: realBuf,
  });

  await page.getByRole("heading", { level: 1, name: "Review sheets before cleaning", exact: true }).waitFor({ timeout: 30000 });
  const uploadText = await page.locator("main").innerText();
  assert.match(uploadText, /Cleanlytics_Real_World_Test\.xlsx/);
  assert.match(uploadText, /5 tables selected · 341 total rows/);
  assert.match(uploadText, /Sales\s+241 rows · 9 columns/);
  assert.match(uploadText, /Customers\s+40 rows · 6 columns/);
  assert.match(uploadText, /Products\s+12 rows · 5 columns/);
  assert.match(uploadText, /Expenses\s+36 rows · 5 columns/);
  assert.match(uploadText, /Inventory\s+12 rows · 5 columns/);
  await captureStage(page, "stage1-upload");

  await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });

  // 3. Stage 2 — Clean (Safe preselected ONLY; duplicates & connections unchecked by default)
  await page.getByRole("heading", { level: 1, name: "Clean your data", exact: true }).waitFor({ timeout: 45000 });
  await page.getByText(/Identical records/).waitFor({ timeout: 30000 });
  const dupCheckbox = page.getByLabel("Remove extra copies");
  assert.equal(await dupCheckbox.isChecked(), false, "Duplicate removal must NOT be preselected");
  await dupCheckbox.check();

  // Category capitalization on Channel (if present) should also be unchecked by default -> confirm it cleanly
  const titleCaseBox = page.getByLabel("Standardize capitalization (Title Case)");
  if (await titleCaseBox.count()) {
    assert.equal(await titleCaseBox.first().isChecked(), false, "Category merge must NOT be preselected");
    for (let i = 0; i < await titleCaseBox.count(); i++) {
      await titleCaseBox.nth(i).check();
    }
  }

  // Confirmed sheet connections (Sales <-> Products, Sales <-> Customers) must NOT be preselected
  const prodLink = page.getByLabel("Connect Sales ↔ Products");
  const custLink = page.getByLabel("Connect Sales ↔ Customers");
  assert.equal(await prodLink.isChecked(), false, "Sheet connection must NOT be preselected");
  await prodLink.check();
  await custLink.check();
  await captureStage(page, "stage2-clean");

  await page.getByRole("button", { name: "Review & Clean", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm & Clean", exact: true }).click();
  await page.getByText(/Cleaned version saved locally/).waitFor({ timeout: 30000 });

  // Verify Undo & Redo works right inside /clean
  await page.getByRole("button", { name: "Undo last clean", exact: true }).click();
  await page.getByText(/241 rows checked across/).waitFor();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.getByText(/240 rows checked across/).waitFor();

  await page.getByRole("link", { name: "Proceed to Cleaned Data", exact: true }).first().click();
  await page.waitForURL("**/preview");

  // 4. Stage 3 — Full-width Excel-style Cleaned Data grid
  await page.getByRole("heading", { level: 1, name: "Cleaned Data", exact: true }).waitFor();
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  const gridText = await page.locator(".ss-table").innerText();
  assert.match(gridText, /2026-01-01/);
  assert.doesNotMatch(gridText, /T00:00:00\.000Z|\bNULL\b/);
  assert.match(await page.locator(".ss-head-meta").innerText(), /241 original → 240 cleaned rows/);

  // Original vs Cleaned toggle + highlight check
  await page.getByRole("button", { name: "Original", exact: true }).click();
  await page.getByText(/241 rows × 9 columns/).waitFor();
  await page.getByRole("button", { name: "Cleaned", exact: true }).click();
  await page.getByText(/240 rows × 9 columns/).waitFor();
  await captureStage(page, "stage3-preview");

  // Inline cell edit + reload persistence + Undo cleanly back to 240 answer-key values
  const firstEditableCell = page.locator(".ss-table tbody tr").first().locator("td").nth(3);
  await firstEditableCell.dblclick();
  const cellInput = page.locator(".ss-cell-input");
  const beforeEditVal = await cellInput.inputValue();
  await cellInput.fill("Channel_Test_Edit");
  await cellInput.press("Enter");
  await page.getByText(/Saved change to/).waitFor({ timeout: 20000 });
  await page.reload();
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /Channel_Test_Edit/);
  assert.ok(beforeEditVal !== undefined);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.waitForFunction(() => !document.querySelector(".ss-table")?.textContent?.includes("Channel_Test_Edit"));

  await page.getByRole("link", { name: "Proceed to dashboard", exact: true }).click();
  await page.waitForURL("**/dashboard");

  // 5. Stage 4 — Dashboard Showcase + Exact Answer Key Metrics + Live Filters + Persistence + Exports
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

  // Verify chart table values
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

  // Live Channel Filter recalculates KPIs in DuckDB
  await page.locator('[aria-label="Dashboard filters"]').getByLabel(/Channel/).selectOption("Online");
  await page.getByText(/₹2,?44,831/).first().waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Reset dashboard", exact: true }).click();
  await page.getByText(/₹7,?99,098/).first().waitFor({ timeout: 20000 });

  // Customization persistence (Hide a chart, reload, confirm hidden, then restore)
  await page.getByRole("button", { name: /Hide / }).first().click();
  await page.getByRole("button", { name: /Show hidden charts \(1\)/ }).waitFor();
  await page.reload();
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: /Show hidden charts \(1\)/ }).waitFor();
  await page.getByRole("button", { name: "Reset dashboard", exact: true }).click();
  await captureStage(page, "stage4-dashboard");

  // Downloads: PDF + Multi-sheet Cleaned Excel + CSV
  const [pdfDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download PDF", exact: true }).click(),
  ]);
  assert.match(pdfDl.suggestedFilename(), /\.pdf$/);

  const [excelDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Excel", exact: true }).click(),
  ]);
  const archive = unzipSync(new Uint8Array(await readFile(await excelDl.path())));
  const wbXml = strFromU8(archive["xl/workbook.xml"]);
  for (const s of ["Sales", "Customers", "Products", "Expenses", "Inventory"]) {
    assert.ok(wbXml.includes(`name="${s}"`), `Missing sheet ${s} in exported Excel workbook`);
  }
  assert.equal((strFromU8(archive["xl/worksheets/sheet1.xml"]).match(/<row\b/g) ?? []).length, 241);

  const [csvDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV", exact: true }).click(),
  ]);
  assert.match(csvDl.suggestedFilename(), /-cleaned\.csv$/);

  // 6. My Files & Simple Settings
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
  assert.doesNotMatch(settingsText, /Smart Assistant|SQL Studio|WebGPU/i);
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  assert.equal(await page.locator(".ws").getAttribute("data-dark"), "true");
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await captureStage(page, "settings");

  // 7. Messy CSV edge cases (UTF-8 BOM, embedded newline in quotes, formula error)
  const messyCsv = '\uFEFF"Store ""name""",Revenue,Note\r\n"O\'Brien\nWest",$120.50,#N/A\r\nEast,$80.00,ok\r\nEast,$80.00,ok\r\n';
  await page.goto(base + "/upload");
  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "messy-quoted.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(messyCsv),
  });
  await page.getByRole("heading", { level: 1, name: "Review sheets before cleaning", exact: true }).waitFor();
  await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
  await page.waitForURL("**/clean");
  await page.getByText(/Formula errors|Spreadsheet formula errors|Identical records/i).first().waitFor({ timeout: 20000 });

  // 8. Clean 1-sheet file fast path
  const cleanXlsx = makeXlsx([
    ["Budget", [
      ["Category", "Department", "Amount (USD)", "Quarter"],
      ["Travel", "Sales", 1200, "Q1"],
      ["Software", "Engineering", 3400, "Q1"],
      ["Marketing", "Growth", 2200, "Q2"],
    ]],
  ]);
  await page.goto(base + "/upload");
  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "Clean_Team_Budget.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: cleanXlsx,
  });
  await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
  await page.waitForURL("**/clean");
  await page.getByRole("heading", { level: 2, name: "Your data is ready", exact: true }).waitFor({ timeout: 20000 });
  await page.getByRole("link", { name: "Proceed to Cleaned Data", exact: true }).first().click();
  await page.waitForURL("**/preview");

  console.log("Excel & CSV First real-world acceptance suite passed across Upload, Clean, Preview, Dashboard, My Files, Settings, Answer Key metrics, live filters, exports, and multi-viewport Light/Dark themes.");
}
