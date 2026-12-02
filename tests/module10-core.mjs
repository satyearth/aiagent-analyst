import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

export const fixture = [
  "region,product,sales,target,day",
  "East,Notebook,100,90,2026-01-01",
  "East,Pen,60,70,2026-01-02",
  "West,Notebook,140,120,2026-01-03",
  "North,Monitor,200,150,2026-01-04",
].join("\n") + "\n";

export async function verifyModule10Core(page, base, commit) {
  await page.goto(base + "/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name: "dashboard-fixture.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(fixture),
  });
  await commit();

  await page.goto(base + "/workspace/dashboard-builder");
  const button = name => page.getByRole("button", { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });

  // Create dashboard & verify Undo/Redo
  await field("New dashboard name").fill("Executive Board");
  await button("Create dashboard").click();
  await button("Add widget").click();
  await page.locator(".ws-widget").first().waitFor();
  assert.equal(await page.locator(".ws-widget").count(), 1);
  await button("Undo").click();
  await page.waitForFunction(() => document.querySelectorAll(".ws-widget").length === 0);
  await button("Redo").click();
  await page.locator(".ws-widget").first().waitFor();
  assert.equal(await page.locator(".ws-widget").count(), 1);

  // Widget 1: Interactive Slicer (region)
  await button("Configure").first().click();
  await page.getByText("Advanced widget type, layout & styling").click();
  await field("Widget title").fill("Region Slicer");
  await field("Widget type").selectOption("slicer");
  await field("Dimension").selectOption("region");
  await button("Apply settings").click();
  await page.getByLabel("Slicer region").getByText("East").waitFor();

  // Widget 2: KPI Card with Target Progress & Sparkline
  await button("Add widget").click();
  await page.locator(".ws-widget").nth(1).waitFor();
  await button("Configure").last().click();
  await field("Widget title").fill("Total Sales KPI");
  await page.getByText("Advanced widget type, layout & styling").click();
  await field("Widget type").selectOption("kpi");
  await field("Measure").selectOption("sales");
  await page.getByLabel("Aggregation", { exact: true }).selectOption("sum");
  await page.getByLabel("Target goal value").fill("500");
  await button("Apply settings").click();
  await page.getByText(/100% of target/).waitFor();

  // Slicer interaction filters KPI -> 160, then Reset restores 500
  await page.getByRole("group", { name: "Slicer region" }).getByRole("checkbox", { name: "East" }).check();
  await page.waitForFunction(() => Number(document.querySelector(".ws-kpi")?.textContent) === 160);
  await button("Reset all filters").click();
  await page.waitForFunction(() => Number(document.querySelector(".ws-kpi")?.textContent) === 500);

  // Widget 3: Pivot Table Matrix
  await button("Add widget").click();
  await page.locator(".ws-widget").nth(2).waitFor();
  await button("Configure").last().click();
  await field("Widget title").fill("Product Matrix");
  await page.getByText("Advanced widget type, layout & styling").click();
  await field("Widget type").selectOption("pivot");
  await field("Dimension").selectOption("region");
  await field("Pivot column").selectOption("product");
  await field("Measure").selectOption("sales");
  await button("Apply settings").click();
  await page.getByRole("columnheader", { name: "Notebook" }).waitFor();

  // Widget 4: Text Card + Shape + Insight + Pareto extended chart
  await button("Add widget").click();
  await page.locator(".ws-widget").nth(3).waitFor();
  await button("Configure").last().click();
  await field("Widget title").fill("Executive Notes");
  await page.getByText("Advanced widget type, layout & styling").click();
  await field("Widget type").selectOption("text");
  await page.getByLabel("Text content").fill("North leads Q1 revenue momentum.");
  await button("Apply settings").click();
  await page.locator(".db-text-card", { hasText: "North leads Q1 revenue momentum." }).waitFor();

  await button("Add widget").click();
  await page.locator(".ws-widget").nth(4).waitFor();
  await button("Configure").last().click();
  await field("Widget title").fill("Pareto Mix");
  await page.getByText("Advanced widget type, layout & styling").click();
  await field("Widget type").selectOption("chart");
  await field("Extended chart type").selectOption("pareto");
  await field("Dimension").selectOption("product");
  await field("Measure").selectOption("sales");
  await button("Apply settings").click();
  await page.getByRole("img", { name: /Pareto visualization/ }).locator("svg").first().waitFor();

  // Selection panel: Lock, Format Painter, Smart tidy layout
  await page.getByText(/Selection panel/).click();
  await page.getByRole("button", { name: "Lock" }).first().click();
  await page.locator('.ws-widget[data-locked="true"]').first().waitFor();
  await button("Copy style").click();
  await button("Apply style").click();
  await button("Smart tidy layout").click();

  // Brand Themes + Guides + Device Preview (Tablet & Mobile) + Library Favorite/Folder/Tags
  await page.getByText("Themes & Brand Kits").click();
  await field("Dashboard theme preset").selectOption("Executive Slate");
  await button("Guides").click();

  await field("Preview layout").selectOption("tablet");
  await page.locator('.db-canvas-frame[data-preview="tablet"]').waitFor();
  await field("Preview layout").selectOption("mobile");
  await page.locator('.db-canvas-frame[data-preview="mobile"]').waitFor();
  await field("Preview layout").selectOption("desktop");

  await button("Library (1)").click();
  await page.getByRole("button", { name: /Favorite/ }).first().click();
  await page.getByLabel("Folder for Executive Board").fill("Exec");
  await page.getByLabel("Search dashboards").fill("Exec");
  await page.getByRole("region", { name: "Dashboard library" }).getByText("Executive Board").waitFor();
  await button("Close library").click();

  if (process.env.MODULE10_SCREENSHOTS) {
    const dir = process.env.MODULE10_SCREENSHOTS;
    await mkdir(dir, { recursive: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: `${dir}/m10-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 768, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: `${dir}/m10-tablet.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Dark theme" }).click();
    await page.waitForFunction(() => document.querySelector(".ws")?.getAttribute("data-dark") === "true");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: `${dir}/m10-mobile-dark.png`, fullPage: true });
  }

  console.log("Module 10 core designer, specialized widgets, slicers, selection/format-painter, library & responsive layouts passed");
}
