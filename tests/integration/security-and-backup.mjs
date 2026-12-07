import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { zipSync, strToU8 } from "fflate";

export async function verifySecurityAndBackup(page, base) {
  let xssTriggered = false;
  page.on("dialog", async dialog => {
    if (/xss/i.test(dialog.message())) xssTriggered = true;
    await dialog.accept();
  });

  // 1. Legacy /workspace redirect compatibility
  await page.goto(base + "/workspace");
  await page.waitForURL("**/upload");

  // 2. XSS & CSV formula injection import -> Cleaned Data grid & CSV export neutralization
  const evilCsv = [
    '"<img src=x onerror=alert(1)>","label",amount',
    '"=1+1","<script>window.__xss=1</script>",-42',
    '"@SUM(A1)","+cmd|calc",10',
    '"-cmd|calc","safe",7',
  ].join("\n") + "\n";

  await page.getByLabel("Choose Excel or CSV files").setInputFiles({
    name: "security.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(evilCsv),
  });
  await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
  await page.waitForURL("**/clean", { timeout: 30000 });
  await page.getByRole("link", { name: "Proceed to Cleaned Data", exact: true }).first().click();
  await page.waitForURL("**/preview", { timeout: 30000 });

  await page.getByRole("cell", { name: "=1+1", exact: true }).waitFor();
  assert.equal(xssTriggered, false);
  assert.equal(await page.evaluate(() => window.__xss), undefined);

  const [csvDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV", exact: true }).click(),
  ]);
  const csvOut = (await readFile(await csvDownload.path())).toString("utf8");
  assert.match(csvOut, /'=1\+1/);
  assert.match(csvOut, /'@SUM\(A1\)/);
  assert.match(csvOut, /'\+cmd\|calc/);
  assert.match(csvOut, /'-cmd\|calc/);
  assert.match(csvOut, /,-42(?:\r?\n|$)/);
  console.log("XSS literal rendering and CSV formula injection neutralization passed");

  // 3. Path traversal guard in My Files backup restore
  const traversalManifest = {
    version: 1,
    app: "cleanlytics",
    exportedAt: Date.now(),
    project: { id: "p1", name: "Evil", opened: Date.now() },
    datasets: [{ id: "d1", name: "x.csv", format: "csv", storageKey: "k1", columns: [{ name: "a", type: "VARCHAR" }], rowCount: 1 }],
    files: { k1: { path: "../evil.bin", bytes: 3 } },
  };
  const traversalZip = zipSync({
    "manifest.json": strToU8(JSON.stringify(traversalManifest)),
    "../evil.bin": strToU8("abc"),
  });
  await page.goto(base + "/files");
  await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
    name: "traversal.cleanlytics.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(traversalZip),
  });
  await page.locator("main [role=alert]").waitFor();
  console.log("Backup archive path traversal rejection passed");

  // 4. Settings theme switches & confirmed Clear saved data
  await page.goto(base + "/settings");
  await page.locator("main").getByRole("button", { name: "Dark", exact: true }).click();
  assert.equal(await page.locator(".ws").getAttribute("data-dark"), "true");
  await page.locator("main").getByRole("button", { name: "Light", exact: true }).click();
  assert.equal(await page.locator(".ws").getAttribute("data-dark"), "false");

  await page.getByRole("button", { name: "Clear saved data", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Clear saved data", exact: true }).click();
  await page.getByText(/cleared/i).waitFor();
  console.log("Settings theme toggle and confirmed Clear saved data passed");
}
