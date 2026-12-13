import { strToU8, zipSync } from "fflate";

const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const doc = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";

function buildSyntheticXlsx(rows) {
  const regions = ["North", "South", "East", "West"];
  const products = ["Ledger", "Planner", "Tracker", "Monitor"];
  const rowXml = new Array(rows + 1);
  rowXml[0] = '<row r="1"><c r="A1" t="inlineStr"><is><t>id</t></is></c><c r="B1" t="inlineStr"><is><t>region</t></is></c><c r="C1" t="inlineStr"><is><t>product</t></is></c><c r="D1" t="inlineStr"><is><t>sales</t></is></c><c r="E1" t="inlineStr"><is><t>order_date</t></is></c></row>';
  for (let i = 1; i <= rows; i++) {
    const r = i + 1;
    const region = regions[i % 4];
    const product = products[i % 4];
    const sales = ((i * 37) % 500) + 10;
    const date = `2026-0${(i % 9) + 1}-${String((i % 28) + 1).padStart(2, "0")}`;
    rowXml[i] = `<row r="${r}"><c r="A${r}"><v>${i}</v></c><c r="B${r}" t="inlineStr"><is><t>${region}</t></is></c><c r="C${r}" t="inlineStr"><is><t>${product}</t></is></c><c r="D${r}"><v>${sales}</v></c><c r="E${r}" t="inlineStr"><is><t>${date}</t></is></c></row>`;
  }
  return Buffer.from(zipSync({
    "[Content_Types].xml": strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    "_rels/.rels": strToU8(`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${doc}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<workbook xmlns="${main}" xmlns:r="${doc}"><sheets><sheet name="Sales" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships xmlns="${pkg}"><Relationship Id="rId1" Type="${doc}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet xmlns="${main}"><sheetData>${rowXml.join("")}</sheetData></worksheet>`),
  }));
}

export async function runExcelFirstBenchmarks(page, base) {
  const sizes = process.env.BENCH_MILLION ? [1_000_000] : [10_000, 100_000];
  const results = [];
  for (const rows of sizes) {
    const t0 = performance.now();
    const xlsxBuffer = buildSyntheticXlsx(rows);
    const genMs = Math.round(performance.now() - t0);
    await page.goto(base + "/upload", { timeout: 120000 });
    const tUpload = performance.now();
    await page.getByLabel("Choose Excel workbook").setInputFiles({
      name: `excel-benchmark-${rows}.xlsx`,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: xlsxBuffer,
    });
    const deadline = performance.now() + 90000;
    while (performance.now() < deadline) {
      const url = page.url();
      if (url.includes("/preview")) break;
      const openBtn = page.getByRole("button", { name: "Open Original Workbook", exact: true });
      if (await openBtn.count()) {
        console.log(`BENCH[${rows}] paused on confirmation:`, await page.locator("main").innerText().catch(() => ""));
        await openBtn.click();
      }
      const alert = page.locator("main [role=alert]");
      if (await alert.count()) throw new Error(`Upload failed at ${rows} rows: ${await alert.innerText()}`);
      await page.waitForTimeout(500);
    }
    if (!page.url().includes("/preview")) {
      const txt = await page.locator("main").innerText().catch(() => "");
      throw new Error(`Timed out waiting for /preview at ${rows} rows. Page: ${page.url()} Text: ${txt.slice(0, 300)}`);
    }
    const uploadToPreviewMs = Math.round(performance.now() - tUpload);
    const tGrid = performance.now();
    await page.locator(".ss-table tbody td").first().waitFor({ timeout: 120000 });
    const gridRenderMs = Math.round(performance.now() - tGrid);

    const tClean = performance.now();
    await page.getByRole("link", { name: "Clean workbook", exact: true }).click();
    await page.waitForURL("**/clean", { timeout: 120000 });
    await page.locator(".sc-panel-sub").filter({ hasNotText: "Scanning" }).waitFor({ timeout: 120000 });
    const cleanScanMs = Math.round(performance.now() - tClean);

    const tDash = performance.now();
    await page.goto(base + "/dashboard", { timeout: 120000 });
    await page.locator(".bn-metrics .bn-metric").first().waitFor({ timeout: 120000 });
    await page.waitForFunction(() => [...document.querySelectorAll(".ws-chart")].every(c => c.querySelector("svg")), { timeout: 120000 });
    const dashMs = Math.round(performance.now() - tDash);

    const row = {
      rows,
      xlsxMB: +(xlsxBuffer.byteLength / (1024 * 1024)).toFixed(2),
      genMs,
      uploadToPreviewMs,
      gridRenderMs,
      cleanScanMs,
      dashMs,
    };
    results.push(row);
    console.log("EXCEL_V2_BENCHMARK:", JSON.stringify(row));
  }
  return results;
}
