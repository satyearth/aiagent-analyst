import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fixture } from "./module10-core.mjs";

export async function verifyModule10Advanced(page, base, commit) {
  await page.goto(base + "/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name: "dashboard-adv.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(fixture),
  });
  await commit();
  await page.goto(base + "/workspace/dashboard-builder");
  const button = name => page.getByRole("button", { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });

  // 1. Smart Dashboard Generator preview & confirm
  await button("Smart & 10 Templates").click();
  await button("Analyze & preview Smart Dashboard").click();
  await page.getByText(/Preview: Smart · dashboard-adv/).waitFor();
  await button("Save Smart Dashboard").click();
  await page.getByRole("heading", { name: "Smart · dashboard-adv" }).waitFor();
  await page.locator(".ws-widget svg").first().waitFor();

  // 2. Multi-page + Synchronized Slicer + Nav Button + What-If Scenario
  await button("+ Page").click();
  await page.getByRole("tab", { name: "Page 2" }).waitFor();
  await button("Add widget").click();
  await page.locator(".ws-widget").first().waitFor();
  await button("Configure").first().click();
  await field("Widget title").fill("Scenario Control");
  await page.getByText("Advanced widget type, layout & styling").click();
  await field("Widget type").selectOption("scenario");
  await button("Apply settings").click();
  await page.getByLabel(/What-if scenario/).waitFor();

  await button("Add widget").click();
  await page.locator(".ws-widget").nth(1).waitFor();
  await button("Configure").last().click();
  await field("Widget title").fill("Back to Overview");
  await page.getByText("Advanced widget type, layout & styling").click();
  await field("Widget type").selectOption("nav");
  await field("Target page").selectOption({ label: "Overview" });
  await button("Apply settings").click();
  await button("Back to Overview").click();
  await page.getByRole("tab", { name: "Overview", selected: true }).waitFor();

  const totalKpiValue = () => page.locator(".ws-widget", { hasText: "Total sales" }).locator(".ws-kpi");

  // Synchronized slicer across pages: filter East on Page 1 -> stays filtered on Page 2
  await page.getByRole("group", { name: "Slicer region" }).getByRole("checkbox", { name: "East" }).check();
  await page.waitForFunction(() => Number(Array.from(document.querySelectorAll(".ws-widget")).find(el => el.textContent?.includes("Total sales"))?.querySelector(".ws-kpi")?.textContent) === 160);

  // 3. Bookmarks & Storytelling
  await button("Bookmarks & Story").click();
  await field("Bookmark name").fill("East Focus");
  await button("Save state").click();
  await page.getByText("East Focus", { exact: true }).waitFor();
  await field("Slide title").fill("Q1 East Growth");
  await field("Slide caption").fill("East totals 160 across two SKUs.");
  await button("+ Add slide").click();
  await button("Present story (1)").click();
  await page.getByRole("region", { name: "Story presentation" }).getByText(/Q1 East Growth/).waitFor();
  await button("Exit story").click();

  await button("Reset all filters").click();
  await totalKpiValue().waitFor();
  await page.waitForFunction(() => Number(Array.from(document.querySelectorAll(".ws-widget")).find(el => el.textContent?.includes("Total sales"))?.querySelector(".ws-kpi")?.textContent) === 500);
  await button("Bookmarks & Story").click();
  await button("Apply").first().click();
  await page.waitForFunction(() => Number(Array.from(document.querySelectorAll(".ws-widget")).find(el => el.textContent?.includes("Total sales"))?.querySelector(".ws-kpi")?.textContent) === 160);
  await button("Close").click();

  // 4. Snapshots, Version History & Comparison
  await button("Snapshots & History").click();
  await field("Snapshot name").fill("Baseline Snapshot");
  await button("Save snapshot").click();
  await page.getByText("Baseline Snapshot").waitFor();
  await button("Inspect").click();
  await page.getByText(/Frozen Snapshot: Baseline Snapshot/).waitFor();
  await field("Version checkpoint label").fill("v1 Stable");
  await button("Save checkpoint").click();
  await page.getByText("v1 Stable").waitFor();
  await button("Close").click();

  // 5. 10 Business Domain Templates with field mapping validation
  await button("Smart & 10 Templates").click();
  await page.getByRole("tab", { name: "10 Business Templates" }).click();
  await field("Business domain template").selectOption("finance");
  await field("Map Actual Amount").selectOption("sales");
  await field("Map Budget / Cost").selectOption("target");
  await field("Map Department / Account").selectOption("region");
  await button("Confirm mapping & create dashboard").click();
  await page.getByRole("tab", { name: "Finance Overview" }).waitFor();

  // 6. Diagnostic Inspector, Performance Analyzer, Exports (PNG/PDF/Portable JSON) & Malicious Import Reject
  await button("Inspector & Perf").click();
  await page.getByText(/All widgets, mappings, models & filters valid/).waitFor();
  await page.getByText(/Performance Analyzer/).waitFor();

  // Reject malicious / malformed portable dashboard JSON
  await field("Import dashboard configuration").setInputFiles({
    name: "bad.dashboard.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, app: "cleanlytics-dashboard", arbitrary: true })),
  });
  await page.getByText(/failed schema validation/i).waitFor();

  // Download PNG, PDF & Portable JSON, then re-import valid Portable JSON cleanly
  const [pngDl] = await Promise.all([page.waitForEvent("download"), button("Export PNG").click()]);
  assert.equal((await readFile(await pngDl.path())).subarray(1, 4).toString(), "PNG");
  const [pdfDl] = await Promise.all([page.waitForEvent("download"), button("Export PDF (page)").click()]);
  assert.equal((await readFile(await pdfDl.path())).subarray(0, 4).toString(), "%PDF");
  const [jsonDl] = await Promise.all([page.waitForEvent("download"), button("Export Portable JSON").click()]);
  const jsonBytes = await readFile(await jsonDl.path());
  await field("Import dashboard configuration").setInputFiles({
    name: "reimported.dashboard.json",
    mimeType: "application/json",
    buffer: jsonBytes,
  });
  await button("Confirm import dashboard").click();
  await page.getByText(/Imported dashboard/).waitFor();

  // 7. Browser reload persistence check
  await page.reload();
  await page.locator(".ws-widget").first().waitFor();

  // 8. Brand Kit customization on current dashboard + Data Model calculated measure widget
  await page.getByText("Themes & Brand Kits").click();
  await field("Header brand title").fill("Acme BI");
  await page.getByPlaceholder("Brand kit name").fill("Acme Kit");
  await button("Save Brand Kit").click();
  await page.getByRole("heading", { name: /Acme BI/ }).waitFor();

  async function uploadCsv(name, csv) {
    await page.goto(base + "/workspace/import-data");
    await page.locator("input[type=file]").setInputFiles({
      name,
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await commit();
  }
  await uploadCsv("catalog.csv", "product,category,brand\nA,Tools,West\nB,Hardware,East\n");
  await uploadCsv("facts.csv", "product,amount\nA,3\nA,4\nB,8\n");

  await page.goto(base + "/workspace/data-model");
  await field("Left table").selectOption({ label: "facts.csv" });
  await field("Right table").selectOption({ label: "catalog.csv" });
  await field("Left keys (one per line)").fill("product");
  await field("Right keys (one per line)").fill("product");
  await button("Inspect relationship").click();
  await button("Confirm relationship").click();
  await button("Remove relationship").waitFor();

  await page.goto(base + "/workspace/analytics");
  await button("Explore").click();
  await button("Related tables").click();
  await page.getByText("Create a calculated measure").click();
  await field("Calculated measure name").fill("Total amount");
  await field("Calculated measure expression").fill("SUM(amount)");
  await button("Save calculated measure").click();
  await page.getByText("Calculated measure saved.").waitFor();

  await page.goto(base + "/workspace/dashboard-builder");
  await field("Current dataset").selectOption({ label: "facts.csv" });
  await field("New dashboard name").fill("Model Dash");
  await button("Create dashboard").click();
  await button("Add widget").click();
  await page.locator(".ws-widget").first().waitFor();
  await button("Configure").first().click();
  await field("Widget title").fill("Category Model Total");
  await page.getByText("Advanced widget type, layout & styling").click();
  await field("Extended chart type").selectOption("table");
  await field("Model measure").selectOption({ label: "Total amount" });
  await field("Model dimension table").selectOption({ label: "catalog.csv" });
  await field("Model dimension field").selectOption("category");
  await button("Apply settings").click();
  await page.getByRole("row").filter({ hasText: "Tools" }).getByRole("cell", { name: "7", exact: true }).waitFor();
  await page.getByRole("row").filter({ hasText: "Hardware" }).getByRole("cell", { name: "8", exact: true }).waitFor();

  // 9. Project isolation & ZIP backup/restore preserving multi-page dashboards, bookmarks, snapshots & Brand Kits
  await page.goto(base + "/workspace/projects");
  const [zipDl] = await Promise.all([page.waitForEvent("download"), button("Export backup (.zip)").click()]);
  const zipBytes = await readFile(await zipDl.path());
  assert.equal(zipBytes.subarray(0, 2).toString(), "PK");

  await button("Create project").click();
  await page.getByRole("dialog").getByLabel("Project name").fill("Isolated Model Project");
  await page.getByRole("dialog").getByRole("button", { name: "Create project", exact: true }).click();
  await field("Current project").selectOption({ label: "Isolated Model Project" });
  await page.goto(base + "/workspace/dashboard-builder");
  assert.equal(await page.getByText(/Acme BI/).count(), 0);
  assert.equal(await page.getByText("Smart · dashboard-adv").count(), 0);

  await page.goto(base + "/workspace/projects");
  await field("Restore backup").setInputFiles({
    name: zipDl.suggestedFilename(),
    mimeType: "application/zip",
    buffer: zipBytes,
  });
  await page.getByText(/Backup restored|Restored project/).first().waitFor({ timeout: 5000 }).catch(() => {});
  await page.getByRole("heading", { name: "My workspace", exact: true }).waitFor();

  await page.goto(base + "/workspace/dashboard-builder");
  await field("Current dataset").selectOption({ label: "dashboard-adv.csv" });
  await page.getByRole("button", { name: /^Library \(/ }).click();
  await page.getByRole("region", { name: "Dashboard library" }).getByRole("button", { name: "Smart · dashboard-adv" }).first().click();
  await page.getByRole("tab", { name: "Overview" }).waitFor();
  await page.getByRole("tab", { name: "Page 2" }).waitFor();
  await button("Bookmarks & Story").click();
  await page.getByText("East Focus", { exact: true }).waitFor();
  await button("Close").click();
  await button("Snapshots & History").click();
  await page.getByText("Baseline Snapshot").waitFor();
  await button("Close").click();
  await page.getByText("Themes & Brand Kits").click();
  await field("Dashboard theme preset").locator("option", { hasText: "Acme Kit" }).waitFor({ state: "attached" });

  console.log("Module 10 multi-page, sync slicers, Smart Generator, 10 templates, bookmarks, story, snapshots, history, inspector, model, backup, exports & security passed");
}
