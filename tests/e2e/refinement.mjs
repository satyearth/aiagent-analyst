import assert from "node:assert/strict";
import { xlsx } from "../integration/intelligent-workbook.mjs";

export async function verifyRefinement(page, base) {
  page.setDefaultTimeout(45000);
  const upload = async rows => {
    await page.goto(base + "/upload");
    await page.getByLabel("Choose Excel workbook").setInputFiles({
      name: "Checks.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: xlsx([["Observations", rows]]),
    });
  };
  await upload([]);
  await page.getByRole("alert").filter({ hasText: /empty|no data/i }).waitFor();
  const header = ["Experiment", "Reading", null, null, "Session", "Minutes"];
  await upload([header, ...Array.from({ length: 12 }, (_, i) => ["X"+i,i,null,null,"S"+i,i+1])]);
  await page.getByRole("button", { name: "Open Original Workbook" }).waitFor();
  assert.ok(await page.locator(".bn-worksheet").count() >= 2);

  await page.reload();
  await page.getByRole("button", {name: "Discard draft"}).click();

  await page.getByLabel("Choose Excel workbook").waitFor({state:"attached"});
  const labels = ["East","EAST","EAST","East","East","West","west","West","NASA"];
  await upload([["Site","Reading","Test Date"], ...labels.map((v,i) =>
    [v, 10 + 2*i, i === 2 ? "2026-02-30" : "2026-01-0"+(i+1)])]);
  await page.locator(".ss-cell").first().waitFor();
  await page.locator('a[href="/clean"]').first().click();
  await page.locator(".sc-custom > summary").click();
  const merge = page.getByLabel(/Standardize capitalization/).first();
  assert.equal(await merge.isChecked(), false);
  await page.getByText(/Invalid or ambiguous dates in Test Date/).first().waitFor();
  await page.getByText("3 cells",{exact:true}).first().waitFor();
  await merge.check();
  await page.getByRole("button",{name:/Review selection/}).click();
  const review = page.getByRole("dialog").last();
  assert.match(await review.innerText(), /3 cell edits/);
  await review.getByRole("button",{name:/Approve & Clean/}).click();
  await page.waitForURL("**/cleaned");
  await page.locator(".ss-cell").first().waitFor();
  const cleaned = await page.locator(".ss-table").innerText();
  assert.match(cleaned, /NASA/);
  assert.doesNotMatch(cleaned, /EAST|west/);
  await page.locator('a[href="/dashboard"]').first().click();
  await page.locator(".bn-metrics").waitFor();
  const sites = page.locator('[aria-label="Dashboard filters"] select').last();
  await sites.selectOption({label:"East"});
  await page.locator(".db-kpi-cell").filter({ hasText: /Mean Reading/ }).getByText("14", {exact:true}).waitFor();
  await page.locator('a[href="/report"]').first().click();
  await page.locator(".rp-kpi-value").filter({hasText:/^14$/}).first().waitFor();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", {name:"Download PDF Report"}).click(),
  ]);
  const { readFile } = await import("node:fs/promises");
  const pdf = (await readFile(await download.path())).toString("latin1");
  assert.match(pdf, /\(14\)/);
  assert.match(pdf, /East/);

  const workers = [];
  page.on("worker", w => workers.push(w.url()));
  const n = 12000;
  await upload([["Record ID","Site","Reading","Hours"], ...Array.from({ length:n },(_,i) =>
    [i+1, "Site "+i%7, i*7919%104729, i%24])]);
  await page.locator(".ss-cell").first().waitFor();
  const decodes = () => workers.filter(url => !url.includes("/duckdb/")).length;
  assert.equal(decodes(), 1, "Preview should reuse the table inspected at upload");
  assert.ok(await page.locator(".ss-table tbody tr").count() < 500);
  assert.match(await page.locator("main").innerText(), /12,?000/);
  await page.reload();
  await page.locator(".ss-cell").first().waitFor();
  assert.equal(decodes(), 2, "One decode after restarting the page");
  assert.match(await page.locator("main").innerText(), /12,?000/);
}
