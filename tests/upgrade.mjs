import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function verifyUpgrade(page, base) {
  const button = (name) => page.getByRole("button", { name, exact: true });

  // 1. Multi-worksheet Excel import into separate datasets
  await page.goto(base + "/workspace/import-data");
  const xlsxBuf = await readFile(new URL("./fixtures/sales.xlsx", import.meta.url));
  await page.locator("input[type=file]").setInputFiles({ name: "sales.xlsx", mimeType: "application/octet-stream", buffer: xlsxBuf });
  await page.getByLabel("Worksheet").waitFor();
  await page.getByText(/Advanced import options/).click();
  const checkboxes = page.locator("fieldset input[type=checkbox]");
  const boxCount = await checkboxes.count();
  assert.ok(boxCount >= 2, "Expected multi-worksheet checkboxes");
  for (let i = 0; i < boxCount; i++) {
    if (!(await checkboxes.nth(i).isChecked())) await checkboxes.nth(i).check();
  }
  await button(`Import ${boxCount} worksheets`).click();
  await page.waitForURL("**/data-preview");
  await page.locator("tbody td").first().waitFor();
  assert.ok((await page.getByLabel("Current dataset").locator("option").count()) >= boxCount);
  console.log("Multi-worksheet Excel batch import passed");

  // 2. Messy retail demo (from Sample Datasets tab) + Cleaning Studio advanced transforms + Data Preview Excel controls
  await page.goto(base + "/workspace/import-data");
  await page.getByRole("tab", { name: /Sample Datasets/ }).click();
  await page.locator("article", { hasText: "Raw Retail Transactions" }).getByRole("button", { name: "Import sample", exact: true }).click();
  await page.waitForURL("**/data-preview");
  await page.locator("tbody td").first().waitFor();

  // Excel-style Data Preview controls
  await button("Density: comfortable").click();
  await button("Density: compact").waitFor();
  await page.getByRole("button", { name: /^Columns/ }).click();
  await page.getByLabel("Pin Region").click();
  await page.getByLabel("Move Region right").click();
  await page.getByLabel("Toggle Channel").click();
  assert.equal(await page.locator("thead th").count(), 5);
  await page.getByLabel("Toggle Channel").click();
  await page.getByRole("button", { name: "Column statistics" }).first().click();
  await page.getByText(/Distinct:/).waitFor();
  console.log("Excel-style Data Preview controls passed");

  // Cleaning Studio new transforms
  await page.goto(base + "/workspace/cleaning-studio");
  await page.getByText(/Quality score \d+%/).waitFor();
  await page.getByText("Missing cells").waitFor();

  const previewAndApply = async (op, col, val, rep) => {
    await page.getByLabel("Operation", { exact: true }).selectOption(op);
    if (col) await page.getByLabel("Column", { exact: true }).selectOption(col);
    if (val !== undefined) await page.locator("section", { hasText: "Transform dataset" }).locator("input").first().fill(val);
    if (rep) await page.locator("section", { hasText: "Transform dataset" }).locator("select").last().selectOption(rep);
    await button("Preview changes").click();
    await button("Apply cleaned version").waitFor();
    const prev = await page.getByLabel("Current dataset").inputValue();
    await button("Apply cleaned version").click();
    await page.waitForFunction((old) => document.querySelector('[aria-label="Current dataset"]').value !== old, prev);
  };

  await previewAndApply("Cap outliers (IQR)", "Units");
  await previewAndApply("Title case", "Region");
  await previewAndApply("Split column", "Order_Date", "-");
  await previewAndApply("Merge columns", "Region", " - ", "Product");
  console.log("Advanced Cleaning Studio transforms (Cap outliers, Title case, Split, Merge) passed");

  // 3. Analytics: Treemap, Insights, Correlation Matrix, Pin to Dashboard
  await page.goto(base + "/workspace/analytics");
  await page.getByText("Automated insights").waitFor();
  await page.getByLabel("Chart", { exact: true }).selectOption("treemap");
  await page.getByRole("img", { name: "treemap chart", exact: true }).locator("svg").waitFor();
  await page.getByText(/Numeric correlation matrix/).click();
  await page.getByRole("img", { name: "heatmap chart", exact: true }).locator("svg").waitFor();
  await button("Add to dashboard").click();
  await page.getByText(/Chart added to Dashboard Builder/).waitFor();
  console.log("Analytics Treemap, insights, correlation matrix, and pin-to-dashboard passed");

  // 4. Dashboard Builder: Templates, Pages, Draggable Fields, Custom Measure, Legend & Export
  await page.goto(base + "/workspace/dashboard-builder");
  await page.getByLabel("Dashboard template").selectOption("distribution");
  await button("Apply template").click();
  await page.getByRole("tab", { name: "Distribution & Spread" }).waitFor();
  await button("Configure").first().click();
  await page.getByText(/Custom measures/).click();
  await page.getByLabel("Name", { exact: true }).fill("Avg Unit Price");
  await page.getByLabel("Expression", { exact: true }).fill('SUM("Revenue") / NULLIF(SUM("Units"), 0)');
  await button("Add measure").click();
  await page.getByLabel("Calculated measure").selectOption({ label: "Avg Unit Price" });
  await page.getByLabel("Show legend").check();
  await button("Apply settings").click();
  await page.locator(".ws-widget svg").first().waitFor();
  const [layoutDl] = await Promise.all([page.waitForEvent("download"), button("Export layout JSON").click()]);
  assert.match(layoutDl.suggestedFilename(), /\.json$/);
  console.log("Dashboard templates, page tabs, custom measure, legend, and JSON export passed");

  // 5. SQL Editor schema chip & Add to dashboard + Smart Assistant prompt chip
  await page.goto(base + "/workspace/sql-editor");
  await page.getByLabel("SQL query").fill("SELECT ");
  await page.getByLabel("SQL query").press("End");
  await page.getByText(/Schema explorer · dataset/).click();
  await page.getByRole("button", { name: /Region/ }).first().click();
  const afterChip = await page.getByLabel("SQL query").textContent();
  assert.equal(afterChip.trim(), 'SELECT "Region"');
  await page.getByLabel("SQL query").fill(afterChip + ", COUNT(*) AS n FROM dataset GROUP BY " + afterChip.slice(7));
  await button("Run query").click();
  await page.getByText(/rows returned/).or(page.locator("main [role=alert]")).first().waitFor();
  const sqlError=page.locator("main [role=alert]");
  if(await sqlError.count())throw new Error(await sqlError.innerText());
  await button("Add to dashboard").click();
  await page.getByText(/Query chart added to Dashboard Builder/).waitFor();

  await page.goto(base + "/workspace/smart-assistant");
  await page.getByLabel("Suggested questions").locator("button").first().click();
  await page.locator(".ws-answer").first().waitFor();
  console.log("SQL schema chips + pin and Smart Assistant prompt chips passed");

  // 6. Projects list
  await page.goto(base + "/workspace/projects");
  await page.getByRole("region", { name: "Local projects" }).getByRole("button", { name: "My workspace", exact: true }).waitFor();
  console.log("Projects list view passed");
}
