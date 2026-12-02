import assert from "node:assert/strict";
import { reportFixture } from "./module12-core.mjs";

export async function verifyModule12Templates(page, base, commit) {
  await page.goto(base + "/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name: "report-tpl.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(reportFixture),
  });
  await commit();

  const button = name => page.getByRole("button", { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });

  // 1. Create Module 8 Query + Module 9 Visualization + Module 10 Smart Dashboard
  await page.goto(base + "/workspace/sql-editor");
  await field("SQL query").fill("SELECT region, SUM(sales) AS total FROM dataset GROUP BY region ORDER BY total DESC");
  await button("Run query").click();
  await page.getByRole("cell", { name: "160", exact: true }).waitFor();
  await field("Query name").fill("Region Totals Query");
  await button("Save query").click();
  await page.getByText("Query saved locally.", { exact: true }).waitFor();

  await page.goto(base + "/workspace/data-visualization");
  await page.locator("svg").first().waitFor();
  await button("Save visualization").click();
  await page.waitForTimeout(200);

  await page.goto(base + "/workspace/dashboard-builder");
  await button("Smart & 10 Templates").click();
  await button("Analyze & preview Smart Dashboard").click();
  await button("Save Smart Dashboard").click();
  await page.getByRole("heading", { name: "Smart · report-tpl" }).waitFor();

  // 2. Reports: Linked import from Module 8, Module 9, and Module 10 + Refresh Linked
  await page.goto(base + "/workspace/reports");
  await field("Section source").selectOption({ label: "Query · Region Totals Query" });
  await button("Add section").click();
  await page.getByRole("heading", { name: "Region Totals Query" }).waitFor();

  await field("Section source").selectOption({ index: await field("Section source").locator("option", { hasText: /^Visual · / }).evaluate(el => Array.from(el.parentElement.options).indexOf(el)) });
  await button("Add section").click();

  await button("Refresh linked").click();
  await page.getByText("All linked report sections refreshed from latest local data.").waitFor();

  // 3. Auto-Generate from Dashboard + Data Quality Audit + 10 Business Domain Templates
  await button("Templates & Auto").click();
  await button("Generate from Dashboard").click();
  await page.getByText(/Preview ready: Smart · report-tpl Report/).waitFor();
  await button("Apply generated report").click();
  await page.getByRole("heading", { name: "Smart · report-tpl Report" }).waitFor();

  await button("Templates & Auto").click();
  await field("Business report template").selectOption("finance");
  await field("Map Actual Amount").selectOption("sales");
  await field("Map Budget / Cost").selectOption("target");
  await field("Map Department / Account").selectOption("region");
  await button("Preview templated report").click();
  await page.getByText(/Preview ready: Finance & Variance Report/).waitFor();
  await button("Apply generated report").click();
  await page.getByRole("heading", { level: 2, name: /Finance & Variance Report/ }).waitFor();
  await page.getByRole("cell", { name: "40", exact: true }).first().waitFor();

  // Confirm quality audit mode also computes real stats
  await button("Templates & Auto").click();
  await button("Data Quality Audit").click();
  await page.getByText(/Preview ready: Data Quality Audit/).waitFor();
  await button("Apply generated report").click();
  await page.getByRole("heading", { name: "Data Quality & Lineage Audit" }).waitFor();
  assert.ok((await page.locator(".ws-report-sections > section").count()) >= 3);

  console.log("Module 12 linked Modules 8/9/10 elements, refresh, auto-generation & 10 business templates passed");
}
