import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function captureDownload(page, trigger) {
  const [download] = await Promise.all([page.waitForEvent("download"), trigger()]);
  const path = await download.path();
  assert.ok(path, "Expected downloaded file path");
  return { name: download.suggestedFilename(), bytes: await readFile(path) };
}

export async function verifyDelivery(page, base, commit) {
  await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
  await page.goto(base + "/workspace/import-data");
  const csv = "region,sales,units\nWest,12,2\nEast,24,4\nEast,30,5\n";
  await page.locator("input[type=file]").setInputFiles({ name: "orders.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await commit();

  // 1. DataPreview local exports (CSV, XLSX, JSON, Parquet)
  for (const [format, check] of [
    ["csv", (b) => assert.match(b.toString("utf8"), /West,12,2/)],
    ["xlsx", (b) => assert.equal(b.subarray(0, 2).toString("ascii"), "PK")],
    ["json", (b) => assert.equal(JSON.parse(b.toString("utf8")).length, 3)],
    ["parquet", (b) => assert.equal(b.subarray(0, 4).toString("ascii"), "PAR1")],
  ]) {
    await page.getByLabel("Export format").selectOption(format);
    const dl = await captureDownload(page, () => page.getByRole("button", { name: "Download data", exact: true }).click());
    assert.equal(dl.name, "orders." + format);
    check(dl.bytes);
  }
  console.log("DataPreview CSV, XLSX, JSON and Parquet local exports passed");

  // 2. SQL Editor query export
  await page.goto(base + "/workspace/sql-editor");
  await page.getByLabel("SQL query").fill("SELECT region, SUM(sales) AS total FROM dataset GROUP BY region ORDER BY total DESC");
  await page.getByRole("button", { name: "Run query", exact: true }).click();
  await page.getByRole("cell", { name: "54", exact: true }).waitFor();
  await page.getByLabel("Export format").selectOption("xlsx");
  const sqlDl = await captureDownload(page, () => page.getByRole("button", { name: "Download data", exact: true }).click());
  assert.equal(sqlDl.name, "orders-query.xlsx");
  assert.equal(sqlDl.bytes.subarray(0, 2).toString("ascii"), "PK");
  console.log("SQL Editor query XLSX export passed");

  // 3. Smart Assistant fallback, top-N, unique, chart pin, refusal, reload
  await page.goto(base + "/workspace/smart-assistant");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.getByText("Optional WebGPU model").click();
  assert.equal(await button("Download or load cached model").isDisabled(), true);
  async function ask(q) {
    await page.getByLabel("Dataset question").fill(q);
    await button("Ask").click();
  }
  await ask("Average sales");
  await page.getByText("metric = 22.0", { exact: true }).waitFor();
  await ask("Unique region");
  await page.getByText("distinct_count = 2", { exact: true }).waitFor();
  await ask("Top 1 region by sales");
  await page.getByText("region = East · metric = 54", { exact: true }).waitFor();
  await ask("Chart sales by region");
  await page.getByText("2 result rows.", { exact: true }).waitFor();
  await page.getByRole("cell", { name: "54", exact: true }).first().waitFor();
  await button("Add dashboard chart").first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Add chart", exact: true }).click();
  await page.getByText("Chart added to Dashboard Builder.").waitFor();
  await ask("Delete all the data");
  await page.locator("main [role=alert]").waitFor();
  await page.reload();
  await page.getByText("Average sales", { exact: true }).waitFor();
  console.log("Fallback, grounded average/unique/top-N/grouped result, SQL refusal, confirmed chart and persistent history passed");

  // 4. Reports: sections, jsPDF download, print preview & print stylesheet
  await page.goto(base + "/workspace/reports");
  await page.getByLabel("Report title").fill("Quarterly sales");
  await page.getByLabel("Description", { exact: true }).fill("Local order analysis");
  for (const source of ["Dataset summary", "KPI", "Analytical findings", "Cleaning summary", "Data table"]) {
    await page.getByLabel("Section source").selectOption(source);
    await button("Add section").click();
  }
  await page.getByLabel("Section source").selectOption({ label: "Assistant charts · Chart sales by region" });
  await button("Add section").click();
  await page.locator(".ws-report svg").waitFor();
  await button("Save report").click();
  const pdfDl = await captureDownload(page, () => button("Download PDF").click());
  assert.equal(pdfDl.name, "Quarterly sales.pdf");
  assert.equal(pdfDl.bytes.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(pdfDl.bytes.byteLength > 1500);
  await button("Print preview").click();
  await page.reload();
  await page.getByRole("heading", { name: "Quarterly sales" }).waitFor();
  assert.equal(await page.locator(".ws-report-sections > section").count(), 6);
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.locator(".ws-toolbar").isVisible(), false);
  await page.emulateMedia({ media: "screen" });
  console.log("Saved report sections, real chart, jsPDF download, query data and print stylesheet passed");

  // 5. Project backup & restore with Zod validation
  await page.goto(base + "/workspace/projects");
  await button("Rename").click();
  await page.getByRole("dialog").getByLabel("Project name").fill("Phase5 Backup");
  await page.getByRole("dialog").getByRole("button", { name: "Rename project", exact: true }).click();
  await page.getByRole("heading", { name: "Phase5 Backup", exact: true }).waitFor();
  const backupDl = await captureDownload(page, () => button("Export backup (.zip)").click());
  assert.equal(backupDl.name, "Phase5 Backup.cleanlytics.zip");
  assert.equal(backupDl.bytes.subarray(0, 2).toString("ascii"), "PK");

  await page.getByLabel("Restore backup").setInputFiles({ name: "corrupt.zip", mimeType: "application/zip", buffer: Buffer.from("not-a-zip") });
  await page.locator("main [role=alert]").waitFor();

  await button("Delete project").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete project", exact: true }).click();
  await page.getByRole("heading", { name: "My workspace", exact: true }).waitFor();

  await page.getByLabel("Restore backup").setInputFiles({ name: backupDl.name, mimeType: "application/zip", buffer: backupDl.bytes });
  await page.getByRole("heading", { name: "Phase5 Backup", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Phase5 Backup", exact: true }).waitFor();

  await page.goto(base + "/workspace/data-preview");
  await page.getByRole("cell", { name: "West", exact: true }).waitFor();
  await page.goto(base + "/workspace/smart-assistant");
  await page.getByText("Average sales", { exact: true }).waitFor();
  await page.goto(base + "/workspace/reports");
  await page.getByRole("heading", { name: "Quarterly sales" }).waitFor();
  assert.equal(await page.locator(".ws-report-sections > section").count(), 6);
  console.log("Project backup export, corrupt backup rejection, full project restore and reload passed");
}
