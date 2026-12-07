import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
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

export async function verifyDatasetIsolation(page, base) {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. Explicitly launch Sample Data first (reproduces the most common leak trigger!)
  await page.goto(base + "/upload");
  await page.getByRole("button", { name: "Try sample data", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });
  await page.getByText(/Sample retail sales/i).first().waitFor({ timeout: 20000 });

  await page.goto(base + "/preview");
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /Planner|Ledger|Tracker|Monitor/);

  await page.goto(base + "/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  assert.match(await page.locator("main").innerText(), /Sample retail sales/i);

  // 2. Upload File 1 (Real-world 5-sheet workbook) into the SAME session -> must completely isolate from Sample data
  const realBuf = await readFile("tests/fixtures/Cleanlytics_Real_World_Test.xlsx");
  await page.goto(base + "/upload");
  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "Cleanlytics_Real_World_Test.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: realBuf,
  });
  await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });
  await page.getByText(/241 rows checked across 9 columns in Sales/).waitFor({ timeout: 30000 });
  assert.doesNotMatch(await page.locator("main").innerText(), /Sample retail sales/i);

  await page.getByRole("link", { name: "Proceed to Cleaned Data", exact: true }).first().click();
  await page.waitForURL("**/preview");
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /O0001/);

  await page.getByRole("link", { name: "Proceed to dashboard", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  const dash1 = await page.locator("main").innerText();
  assert.match(dash1, /Cleanlytics_Real_World_Test/);
  assert.match(dash1, /Net sales\s+₹/);
  assert.doesNotMatch(dash1, /Sample retail sales/i);

  // 3. Failed upload right after valid data -> must show alert error and NEVER show sample fallback
  await page.goto(base + "/upload");
  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "broken-report.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from("not-a-valid-zip-or-xlsx"),
  });
  await page.getByRole("alert").filter({ hasText: /Could not read "broken-report\.xlsx"/ }).waitFor({ timeout: 15000 });
  assert.equal(await page.getByRole("heading", { name: /Resume/ }).count(), 0);

  // 4. Upload File 2 (Distinct single CSV: HR Workforce) -> must NOT inherit Sample OR Real_World Sales!
  const hrCsv = [
    "Employee Name,Department,Salary_USD,Start Date",
    "Maya Lin,Engineering,128000,2024-02-10",
    "Carlos Ruiz,Design,112000,2024-05-14",
    "Priya Nair,Engineering,136000,2023-11-01",
    "Liam Patel,Finance,98000,2025-01-19",
  ].join("\n");
  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "HR_Workforce_Pay.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(hrCsv),
  });
  await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });
  await page.getByText(/4 rows checked across 4 columns in HR_Workforce_Pay/).waitFor({ timeout: 25000 });
  assert.doesNotMatch(await page.locator("main").innerText(), /Sample retail sales|O0001/i);

  await page.getByRole("link", { name: "Proceed to Cleaned Data", exact: true }).first().click();
  await page.waitForURL("**/preview");
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  const hrGrid = await page.locator(".ss-table").innerText();
  assert.match(hrGrid, /Maya Lin/);
  assert.match(hrGrid, /Carlos Ruiz/);
  assert.doesNotMatch(hrGrid, /Sample|O0001|Planner/);

  await page.getByRole("link", { name: "Proceed to dashboard", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  const dash2 = await page.locator("main").innerText();
  assert.match(dash2, /HR_Workforce_Pay/);
  assert.doesNotMatch(dash2, /Net sales|Gross profit|Sample retail sales|Office Chair/i);

  const [hrCsvDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV", exact: true }).click(),
  ]);
  const hrCsvBytes = await readFile(await hrCsvDl.path(), "utf8");
  assert.match(hrCsvBytes, /Maya Lin/);
  assert.doesNotMatch(hrCsvBytes, /Planner|O0001/);

  // 5. Upload File 3 (Distinct 2-sheet Excel workbook: Marketing Campaigns) -> must display ONLY Marketing data & export ONLY Marketing sheets!
  const mktXlsx = makeXlsx([
    ["Campaigns", [
      ["Campaign", "Channel", "Spend", "Clicks"],
      ["Spring Launch", "Search", 4200, 1850],
      ["Partner Push", "Newsletter", 1900, 740],
      ["Summer Promo", "Video", 3100, 1210],
    ]],
    ["Targets", [
      ["Channel", "Quarter", "GoalClicks"],
      ["Search", "Q2", 2000],
      ["Video", "Q2", 1500],
    ]],
  ]);
  await page.goto(base + "/upload");
  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "Marketing_Campaigns.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: mktXlsx,
  });
  await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });
  await page.getByText(/3 rows checked across 4 columns in Campaigns/).waitFor({ timeout: 25000 });

  await page.getByRole("link", { name: "Proceed to Cleaned Data", exact: true }).first().click();
  await page.waitForURL("**/preview");
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  const mktGrid = await page.locator(".ss-table").innerText();
  assert.match(mktGrid, /Spring Launch/);
  assert.doesNotMatch(mktGrid, /Maya Lin|O0001|Planner/);

  await page.getByRole("link", { name: "Proceed to dashboard", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  const dash3 = await page.locator("main").innerText();
  assert.match(dash3, /Marketing_Campaigns/);
  assert.doesNotMatch(dash3, /Maya Lin|Office Chair|Sample retail sales/i);

  const [mktExcelDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Excel", exact: true }).click(),
  ]);
  const archive = unzipSync(new Uint8Array(await readFile(await mktExcelDl.path())));
  const wbXml = strFromU8(archive["xl/workbook.xml"]);
  assert.ok(wbXml.includes('name="Campaigns"'));
  assert.ok(wbXml.includes('name="Targets"'));
  assert.ok(!wbXml.includes('name="Sales"'));

  // 6. Reload persistence preserves File 3 (Marketing_Campaigns), NEVER reverting to Sample data
  await page.reload();
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  assert.match(await page.locator("main").innerText(), /Marketing_Campaigns/);
  assert.doesNotMatch(await page.locator("main").innerText(), /Sample retail sales/i);

  // 7. My Files preserves ALL saved files cleanly (Marketing, HR, Real World, Sample data) and switches reliably
  await page.goto(base + "/files");
  await page.getByText(/HR_Workforce_Pay\.csv/).waitFor({ timeout: 20000 });
  const filesText = await page.locator("main").innerText();
  assert.match(filesText, /Marketing_Campaigns\.xlsx/);
  assert.match(filesText, /HR_Workforce_Pay\.csv/);
  assert.match(filesText, /Cleanlytics_Real_World_Test\.xlsx/);
  assert.match(filesText, /Sample retail sales\.csv/);

  // Switch back to HR_Workforce_Pay from My Files and verify Cleaned Data displays Maya Lin
  const hrCard = page.locator("li", { hasText: "HR_Workforce_Pay.csv" });
  await hrCard.getByRole("button", { name: "Cleaned Data", exact: true }).click();
  await page.waitForURL("**/preview");
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /Maya Lin/);

  // Reload again after switching -> still HR_Workforce_Pay!
  await page.reload();
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /Maya Lin/);

  console.log("Dataset isolation & multi-file sequential regression passed (Sample + Real World Test + Failed Upload + HR CSV + Marketing XLSX + Reload + My Files switching).");
}

export async function verifyIsolationRestart(chromium, base, launchOpts) {
  const profile = await mkdtemp(resolve(".next", "isolation-restart-"));
  const launch = () => chromium.launchPersistentContext(profile, { ...launchOpts, serviceWorkers: "block" });
  let context;
  try {
    context = await launch();
    let page = await context.newPage();
    await page.route("**/*", route => {
      const origin = new URL(route.request().url()).origin;
      return origin === new URL(base).origin ? route.continue() : route.abort();
    });

    // Launch sample data, then upload a real file before closing browser completely
    await page.goto(base + "/upload");
    await page.getByRole("button", { name: "Try sample data", exact: true }).click();
    await page.waitForURL("**/clean", { timeout: 30000 });

    await page.goto(base + "/upload");
    await page.getByLabel("Choose Excel or CSV files").setInputFiles({
      name: "Restart_Budget.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Category,Amount\nRent,2400\nUtilities,320\n"),
    });
    await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
    await page.waitForURL("**/clean", { timeout: 30000 });
    await page.getByRole("link", { name: "Proceed to Cleaned Data", exact: true }).first().click();
    await page.waitForURL("**/preview");
    await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
    assert.match(await page.locator(".ss-table").innerText(), /Utilities/);
    await context.close();

    // Restart browser with persistent IndexedDB + OPFS profile
    context = await launch();
    page = await context.newPage();
    await page.route("**/*", route => {
      const origin = new URL(route.request().url()).origin;
      return origin === new URL(base).origin ? route.continue() : route.abort();
    });
    await page.goto(base + "/dashboard");
    await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
    const text = await page.locator("main").innerText();
    assert.match(text, /Restart_Budget/);
    assert.doesNotMatch(text, /Sample retail sales/i);

    await page.goto(base + "/files");
    await page.getByText(/Restart_Budget\.csv/).waitFor({ timeout: 20000 });
    assert.match(await page.locator("main").innerText(), /Sample retail sales\.csv/);
    console.log("Browser restart recovery passed with strict isolation preserved.");
  } finally {
    await context?.close().catch(() => {});
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}
