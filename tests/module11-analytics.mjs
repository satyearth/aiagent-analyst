import { aiFixture } from "./module11-core.mjs";

export async function verifyModule11Analytics(page, base, commit) {
  await page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
  const field = name => page.getByLabel(name, { exact: true });
  const button = name => page.getByRole("button", { name, exact: true });
  async function ask(q) {
    await field("Dataset question").fill(q);
    await button("Ask").click();
  }

  // 1. Analytics + Forecast + Pareto + Correlation!=Causation + Domain Libraries + Cross-module saves
  await page.goto(base + "/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name: "ai-analytics.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(aiFixture),
  });
  await commit();

  await page.goto(base + "/workspace/smart-assistant");
  await ask("Forecast sales next 3 periods");
  await page.getByText(/Forecasted 3 future monthly periods/).waitFor();
  await page.locator(".ws-answer svg").first().waitFor();

  await ask("Pareto analysis of sales by region");
  await page.getByText(/Pareto completed/).waitFor();

  await ask("Correlate sales and units");
  await page.getByText(/does NOT establish causation/).waitFor();

  // 10 Domain Question Library execution
  await page.getByText(/10 Domain Question Libraries/).click();
  await field("Domain question library").selectOption("finance");
  await page.getByLabel("Domain prompts").locator("button").first().click();
  await page.getByText(/rows = 6|metric =/).first().waitFor();

  // Calculated Measure Formula proposal + confirmation
  await ask("Suggest calculated measure for sales and units");
  await page.getByText(/Validated Formula/).waitFor();
  await button("Save calculated measure").click();
  await page.getByRole("dialog").getByRole("button", { name: "Save measure", exact: true }).click();
  await page.getByText(/saved to Dashboard Builder/i).waitFor();

  // Smart Dashboard generation + explicit confirmation
  await ask("Create dashboard for ai-analytics.csv");
  await page.getByText(/Generated Smart Dashboard:/).waitFor();
  await button("Save generated dashboard").click();
  await page.getByRole("dialog").getByRole("button", { name: "Create dashboard", exact: true }).click();
  await page.getByText(/Dashboard "Smart · ai-analytics" saved/).waitFor();

  // Save chart to Module 9 Visualization Studio & SQL query to Module 8 SQL Editor
  await ask("Chart sales by region");
  await page.getByText("2 result rows.", { exact: true }).first().waitFor().catch(() => {});
  await page.getByText("4 result rows.", { exact: true }).waitFor();
  await button("Save to Visualization Studio").first().click();
  await page.getByText(/to Visualization Studio\./).waitFor();
  await button("Save to SQL Editor").first().click();
  await page.getByText("Saved SQL query to SQL Editor.", { exact: true }).waitFor();

  // Verify saved artifacts in Module 8, Module 9, Module 10
  await page.goto(base + "/workspace/data-visualization");
  await button("Library").click();
  await page.getByRole("button", { name: "Chart sales by region", exact: true }).waitFor();

  await page.goto(base + "/workspace/sql-editor");
  await page.getByText(/Saved queries \(/).click();
  await page.getByRole("button", { name: "Chart sales by region", exact: true }).waitFor();

  await page.goto(base + "/workspace/dashboard-builder");
  await page.getByRole("heading", { name: "Smart · ai-analytics" }).waitFor();

  // 2. Non-destructive Cleaning Recommendation preview & explicit snapshot confirmation
  await page.goto(base + "/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name: "dirty-dups.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("item,val\nA,10\nA,10\nB,20\n"),
  });
  await commit();

  await page.goto(base + "/workspace/smart-assistant");
  await ask("Check missing values and duplicates");
  await page.getByText(/Remove exact duplicate rows \(1 row\(s\) affected\)/).waitFor();
  await button("Apply cleaned snapshot").click();
  await page.getByRole("dialog").getByRole("button", { name: "Create cleaned snapshot", exact: true }).click();
  await page.getByText(/Created new cleaned dataset snapshot/).waitFor();
  await field("Current dataset").locator("option:checked").filter({ hasText: /cleaned/ }).waitFor({ state: "attached" });

  console.log("Module 11 Module 7 forecast/Pareto/correlation, domains, measures, Smart Dashboard, cross-module saves & cleaning passed");
}
