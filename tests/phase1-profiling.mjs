import assert from "node:assert/strict";

export async function verifyPhase1Profiling(page, base, commit) {
  const messyCsv = [
    "id,customer,email,region,sales,cost,joined",
    "1,Alice Smith,alice@example.com,North,100,40,2026-01-01",
    "2,Alice Smth,alice2@example.com, north ,110,45,2026-01-02",
    "3,Bob Jones,bob@example.com,South,120,50,2026-01-03",
    "4,Cara Lee,cara@example.com,NORTH,130,55,2026-01-04",
    "5,Dan Ray,,South,9500,60,2026-01-05",
    "5,Dan Ray,,South,9500,60,2026-01-05",
    "6,Eva Kim,eva@example.com,East,85,120,2026-01-06",
  ].join("\n");

  await page.goto(base + "/workspace/import-data");
  await page.locator("input[type=file]").setInputFiles({
    name: "profiling_messy.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(messyCsv),
  });
  await commit();

  // Navigate to Data Profiling and verify auto-profiling
  await page.getByRole("link", { name: "Continue to Data Profiling" }).click();
  await page.waitForURL("**/data-profiling");
  await page.getByLabel("Dataset quality metrics").waitFor();

  // Verify exact duplicate, fuzzy duplicate candidate, and score render
  await page.getByText("1 exact", { exact: true }).waitFor();
  await page.getByText(/Fuzzy candidates:/).waitFor();
  await page.locator(".ws-chart svg").first().waitFor();

  // Inspect column distributions & PII hints & stats
  await page.getByLabel("Select column to inspect").selectOption("sales");
  await page.getByText("StdDev / Variance").waitFor();
  await page.getByText(/IQR outliers/).first().waitFor();

  await page.getByLabel("Select column to inspect").selectOption("email");
  await page.getByLabel('Selected column statistical details').getByText(/Possible sensitive data.*Email/).waitFor();

  await page.getByLabel("Select column to inspect").selectOption("region");
  await page.getByText("Case/space variants").waitFor();

  // Consent checklist: all checkboxes unselected by default
  const checkBoxes = page.getByLabel("Detected issues and recommendations").locator('input[type="checkbox"]');
  const cbCount = await checkBoxes.count();
  assert.ok(cbCount >= 3, `Expected at least 3 detected issues, got ${cbCount}`);
  for (let i = 0; i < cbCount; i++) {
    assert.equal(await checkBoxes.nth(i).isChecked(), false, "Issue checkbox must start unselected");
  }
  await assert.equal(await page.getByRole("button", { name: /Review selected in Cleaning Studio \(0\)/ }).isDisabled(), true);

  // Inspect affected rows read-only drawer
  await page.getByRole("button", { name: "Inspect affected rows" }).first().click();
  await page.getByLabel("Affected rows inspector").waitFor();
  assert.deepEqual(await page.getByLabel("Affected rows inspector").locator("tbody tr td:first-child").allTextContents(), ["5", "5"]);
  await page.getByRole("button", { name: "Close inspector" }).click();

  // Add and evaluate custom quality validation rules (range + cross_column)
  await page.getByPlaceholder("e.g. Units positive").fill("Sales under 1000");
  await page.getByLabel("Quality rule type").selectOption("range");
  await page.getByLabel("Quality rule column").selectOption("sales");
  await page.getByLabel("Rule min").fill("0");
  await page.getByLabel("Rule max").fill("1000");
  await page.getByRole("button", { name: "Add rule" }).click();
  await page.getByText(/FAIL \(2 rows/).waitFor();

  await page.getByPlaceholder("e.g. Units positive").fill("Cost <= Sales");
  await page.getByLabel("Quality rule type").selectOption("cross_column");
  await page.getByLabel("Quality rule column").selectOption("cost");
  await page.getByLabel("Rule second column").selectOption("sales");
  await page.getByRole("button", { name: "Add rule" }).click();
  await page.getByText(/FAIL \(1 rows/).waitFor();

  // Reload to verify cached profile and saved quality rules persist without mutating dataset rows
  await page.reload();
  await page.getByText("Sales under 1000").waitFor();
  await page.getByRole("button", { name: "Run validation rules" }).click();
  await page.getByText(/FAIL \(2 rows/).waitFor();
  await page.getByRole("button", { name: "Inspect failing rows" }).first().click();
  await page.getByText(/Rule failed: Sales under 1000/).waitFor();

  // Select one fix checkbox and verify Review button enables
  await checkBoxes.first().check();
  assert.equal(await page.getByRole("button", { name: /Review selected in Cleaning Studio \(1\)/ }).isEnabled(), true);

  // Check mobile responsive dark layout
  await page.setViewportSize({ width: 375, height: 780 });
  await page.getByRole("button", { name: "Dark theme" }).click();
  assert.equal(await page.locator(".ws").getAttribute("data-dark"), "true");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log("Phase 1 Data Profiling auto-audit, fuzzy/PII diagnostics, rules persistence, consent flow, and mobile dark layout passed");
}
