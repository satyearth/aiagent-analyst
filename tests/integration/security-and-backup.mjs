import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { zipSync, unzipSync, strFromU8, strToU8 } from "fflate";

const esc = s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const mainNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const docNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkgNs = "http://schemas.openxmlformats.org/package/2006/relationships";

function makeXlsx(sheets) {
  const entries = {};
  for (const [i, [, rows]] of sheets.entries()) {
    const xml = rows.map((row, r) => `<row r="${r + 1}">${row.map((val, c) => {
      if (val == null || val === "") return "";
      const addr = String.fromCharCode(65 + c) + (r + 1);
      return typeof val === "number"
        ? `<c r="${addr}"><v>${val}</v></c>`
        : `<c r="${addr}" t="inlineStr"><is><t xml:space="preserve">${esc(val)}</t></is></c>`;
    }).join("")}</row>`).join("");
    entries[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`<worksheet xmlns="${mainNs}"><sheetData>${xml}</sheetData></worksheet>`);
  }
  return Buffer.from(zipSync({
    ...entries,
    "[Content_Types].xml": strToU8(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": strToU8(`<Relationships xmlns="${pkgNs}"><Relationship Id="rId1" Type="${docNs}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>${sheets.map(([n], i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships xmlns="${pkgNs}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${docNs}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
  }));
}

export async function verifySecurityAndBackup(page, base) {
  let xssTriggered = false;
  page.on("dialog", async dialog => {
    if (/xss/i.test(dialog.message())) xssTriggered = true;
    await dialog.accept();
  });

  // 1. Legacy /workspace redirect compatibility
  await page.goto(base + "/workspace");
  await page.waitForURL("**/upload");

  // 2. XSS & formula injection in .xlsx workbook -> literal rendering in Original Workbook & formula-safe CSV export from Dashboard
  const evilXlsx = makeXlsx([
    ["Payload", [
      ['<img src=x onerror=alert(1)>', "label", "amount"],
      ["=1+1", "<script>window.__xss=1</script>", -42],
      ["@SUM(A1)", "+cmd|calc", 10],
      ["-cmd|calc", "safe", 7],
    ]],
  ]);

  await page.getByLabel("Choose Excel workbook").setInputFiles({
    name: "security.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: evilXlsx,
  });
  if (await page.getByRole("button", { name: "Open Original Workbook", exact: true }).count()) {
    await page.getByRole("button", { name: "Open Original Workbook", exact: true }).click();
  }
  await page.waitForURL("**/preview", { timeout: 30000 });
  await page.locator(".ss-table .ss-rownum").first().waitFor({ timeout: 20000 });

  await page.getByRole("cell", { name: "=1+1", exact: true }).waitFor();
  assert.equal(xssTriggered, false);
  assert.equal(await page.evaluate(() => window.__xss), undefined);

  await page.goto(base + "/dashboard");
  await page.locator(".bn-metrics").waitFor({ timeout: 30000 });
  await page.getByText("Downloads", { exact: true }).click();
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
    datasets: [{ id: "d1", name: "x.xlsx", format: "xlsx", storageKey: "k1", columns: [{ name: "a", type: "VARCHAR" }], rowCount: 1 }],
    files: { k1: { path: "../evil.bin", bytes: 3 } },
  };
  const traversalZip = zipSync({
    "manifest.json": strToU8(JSON.stringify(traversalManifest)),
    "../evil.bin": strToU8("abc"),
  });
  await page.goto(base + "/files");
  await page.locator("main .ws-action-menu summary").first().click();
  const [archive] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download backup (.zip)" }).first().click(),
  ]);
  assert.ok(archive.suggestedFilename().endsWith(".analyst.zip"));
  const entries = unzipSync(await readFile(await archive.path()));
  const manifest = JSON.parse(strFromU8(entries["manifest.json"]));
  assert.equal(manifest.app, "analyst");
  const saved = page.locator("main li.bn-panel");
  let expected = await saved.count();
  for (const app of ["analyst", "analysislab", "cleanlytics"]) {
    await page.reload();
    entries["manifest.json"] = strToU8(JSON.stringify({ ...manifest, app }));
    await page.getByLabel("Restore backup", { exact: true }).setInputFiles({
      name: "project." + app + ".zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(entries)),
    });
    await saved.nth(expected++).waitFor();
    await page.reload();
    await saved.nth(expected - 1).waitFor();
    assert.equal(await saved.count(), expected);
    assert.equal(await page.getByText("security.xlsx", { exact: true }).count(), expected);
  }
  console.log("Current and legacy backup restore passed");
  await page.reload();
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
  await page.getByText("All saved browser data has been cleared.").waitFor({ timeout: 20000 });
  await page.goto(base + "/files");
  await page.getByRole("heading", { level: 1, name: "My Files", exact: true }).waitFor();
  assert.equal(await page.locator("li.bn-panel").count(), 0);
  console.log("Settings theme switch and Clear saved data confirmed flow passed");
}
