import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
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

async function uploadWorkbookAndOpenPreview(page, fileName, buffer) {
  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: fileName,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer,
  });
  await page.waitForFunction(
    () => location.pathname === "/preview" || Boolean(document.querySelector("button")?.textContent?.includes("Open Original Workbook")) || Boolean([...document.querySelectorAll("button")].find(b => b.textContent?.trim() === "Open Original Workbook")),
    { timeout: 45000 },
  );
  const openBtn = page.getByRole("button", { name: "Open Original Workbook", exact: true });
  if (await openBtn.count()) await openBtn.click();
  await page.waitForURL("**/preview", { timeout: 30000 });
}

export async function verifyDatasetIsolation(page, base) {
  await page.setViewportSize({ width: 1280, height: 900 });

  // 1. Explicitly launch Example Excel Workbook first
  await page.goto(base + "/upload");
  await page.getByRole("button", { name: "Try an example workbook", exact: true }).click();
  await page.waitForURL("**/preview", { timeout: 30000 });
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /SO-1001|North|West/i);

  await page.getByRole("link", { name: "Clean workbook", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });
  await page.goto(base + "/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  assert.match(await page.locator("main").innerText(), /Sample_Retail_Workbook/i);

  // 2. Upload File 1 (Real-world 5-sheet workbook) into SAME session -> strictly isolated from example workbook
  const realBuf = await readFile("tests/fixtures/AnalysisLab_Real_World_Test.xlsx");
  await page.goto(base + "/upload");
  await uploadWorkbookAndOpenPreview(page, "AnalysisLab_Real_World_Test.xlsx", realBuf);
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /O0001/);
  assert.doesNotMatch(await page.locator("main").innerText(), /Sample_Retail_Workbook/i);

  await page.getByRole("link", { name: "Clean workbook", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });
  await page.getByText("Inspect examples & choose fixes",{exact:true}).click();
  await page.getByText(/Identical records/).waitFor({ timeout: 30000 });
  await page.getByLabel("Remove extra copies").check();
  await page.getByRole("button", { name: /Review selection/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve & Clean", exact: true }).click();
  await page.waitForURL("**/cleaned", { timeout: 30000 });
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });

  await page.getByRole("link", { name: "Generate Dashboard", exact: true }).click();
  await page.waitForURL("**/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  const dash1 = await page.locator("main").innerText();
  assert.match(dash1, /AnalysisLab_Real_World_Test/);
  assert.match(dash1, /Net sales\s+₹/);
  assert.doesNotMatch(dash1, /Sample_Retail_Workbook/i);

  // 3. Failed & disallowed uploads right after valid data -> clear alert, NEVER sample fallback
  await page.goto(base + "/upload");
  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: "broken-report.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from("not-a-valid-zip-or-xlsx"),
  });
  await page.getByRole("alert").filter({ hasText: /Could not read "broken-report\.xlsx"/ }).waitFor({ timeout: 15000 });
  assert.equal(await page.getByRole("heading", { name: /Resume/ }).count(), 0);

  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: "rejected.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("a,b\n1,2\n"),
  });
  await page.getByRole("alert").filter({ hasText: /CSV upload is coming soon|Microsoft Excel \(\.xlsx\) workbook/ }).waitFor({ timeout: 15000 });

  // 4. Upload File 2 (HR Workforce Excel workbook) -> ZERO leakage from Sample or Real_World
  const hrXlsx = makeXlsx([
    ["Staff", [
      ["Employee Name", "Department", "Salary USD", "Start Date"],
      ["Maya Lin", "Engineering", 128000, "2024-02-10"],
      ["Carlos Ruiz", "Design", 112000, "2024-05-14"],
      ["Priya Nair", "Engineering", 136000, "2023-11-01"],
      ["Liam Patel", "Finance", 98000, "2025-01-19"],
    ]],
  ]);
  await uploadWorkbookAndOpenPreview(page, "HR_Workforce_Pay.xlsx", hrXlsx);
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  const hrGrid = await page.locator(".ss-table").innerText();
  assert.match(hrGrid, /Maya Lin/);
  assert.match(hrGrid, /Carlos Ruiz/);
  assert.doesNotMatch(hrGrid, /Sample|O0001|SO-1001/);

  await page.goto(base + "/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  const dash2 = await page.locator("main").innerText();
  assert.match(dash2, /HR_Workforce_Pay/);
  assert.doesNotMatch(dash2, /Net sales|Gross profit|Sample_Retail_Workbook|Office Chair/i);

  await page.getByText("Downloads",{exact:true}).click();
  const [hrCsvDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV", exact: true }).click(),
  ]);
  const hrCsvBytes = await readFile(await hrCsvDl.path(), "utf8");
  assert.match(hrCsvBytes, /Maya Lin/);
  assert.doesNotMatch(hrCsvBytes, /O0001|SO-1001/);

  // 5. Upload File 3 (Marketing Campaigns 2-sheet Excel) -> exports ONLY Marketing sheets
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
  await uploadWorkbookAndOpenPreview(page, "Marketing_Campaigns.xlsx", mktXlsx);
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  const mktGrid = await page.locator(".ss-table").innerText();
  assert.match(mktGrid, /Spring Launch/);
  assert.doesNotMatch(mktGrid, /Maya Lin|O0001|SO-1001/);

  await page.goto(base + "/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  const dash3 = await page.locator("main").innerText();
  assert.match(dash3, /Marketing_Campaigns/);
  assert.doesNotMatch(dash3, /Maya Lin|Office Chair|Sample_Retail_Workbook/i);

  await page.getByText("Downloads",{exact:true}).click();
  const [mktExcelDl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Excel", exact: true }).click(),
  ]);
  const archive = unzipSync(new Uint8Array(await readFile(await mktExcelDl.path())));
  const wbXml = strFromU8(archive["xl/workbook.xml"]);
  assert.ok(wbXml.includes('name="Campaigns"'));
  assert.ok(wbXml.includes('name="Targets"'));
  assert.ok(!wbXml.includes('name="Sales"'));

  // 6. Reload persistence keeps Marketing_Campaigns
  await page.reload();
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  assert.match(await page.locator("main").innerText(), /Marketing_Campaigns/);
  assert.doesNotMatch(await page.locator("main").innerText(), /Sample_Retail_Workbook/i);

  // 7. My Files preserves all saved workbooks and switches cleanly
  await page.goto(base + "/files");
  await page.getByText(/HR_Workforce_Pay\.xlsx/).waitFor({ timeout: 20000 });
  const filesText = await page.locator("main").innerText();
  assert.match(filesText, /Marketing_Campaigns\.xlsx/);
  assert.match(filesText, /HR_Workforce_Pay\.xlsx/);
  assert.match(filesText, /AnalysisLab_Real_World_Test\.xlsx/);
  assert.match(filesText, /Sample_Retail_Workbook\.xlsx/);

  const hrCard = page.locator("li", { hasText: "HR_Workforce_Pay.xlsx" });
  await hrCard.getByRole("button", { name: /Original Workbook|Cleaned Workbook/ }).click();
  await page.waitForURL(/\/(preview|cleaned)$/);
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /Maya Lin/);

  await page.reload();
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
  assert.match(await page.locator(".ss-table").innerText(), /Maya Lin/);

  console.log("Dataset isolation & multi-file sequential regression passed (Example + Real World + Failed/CSV Rejection + HR + Marketing + Reload + My Files switching).");
}

export async function verifyIsolationRestart(chromium, base, launchOpts) {
  const profile = await mkdtemp(join(tmpdir(), "analyst-isolation-restart-"));
  const launch = () => chromium.launchPersistentContext(profile, { ...launchOpts, serviceWorkers: "block" });
  let context;
  try {
    context = await launch();
    let page = await context.newPage();
    await page.route("**/*", route => {
      const origin = new URL(route.request().url()).origin;
      return origin === new URL(base).origin ? route.continue() : route.abort();
    });

    await page.goto(base + "/upload");
    await page.getByRole("button", { name: "Try an example workbook", exact: true }).click();
    await page.waitForURL("**/preview", { timeout: 30000 });

    await page.goto(base + "/upload");
    const budgetXlsx = makeXlsx([
      ["Budget", [
        ["Category", "Amount"],
        ["Rent", 2400],
        ["Utilities", 320],
      ]],
    ]);
    await uploadWorkbookAndOpenPreview(page, "Restart_Budget.xlsx", budgetXlsx);
    await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });
    assert.match(await page.locator(".ss-table").innerText(), /Utilities/);
    await context.close();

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
    assert.doesNotMatch(text, /Sample_Retail_Workbook/i);

    await page.goto(base + "/files");
    await page.getByText(/Restart_Budget\.xlsx/).waitFor({ timeout: 20000 });
    assert.match(await page.locator("main").innerText(), /Sample_Retail_Workbook\.xlsx/);
    console.log("Browser restart recovery passed with strict isolation preserved.");
  } finally {
    await context?.close().catch(() => {});
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
