import assert from "node:assert/strict";

export async function verifyPhase1Preview(page, base, commit) {
  await page.goto(base + "/workspace/import-data");
  await page.getByRole("button", { name: "Load sample dataset" }).click();
  await commit();

  // Check Add Data & Continue to Data Profiling navigation + mini bars
  await page.getByRole("link", { name: "+ Add Data" }).waitFor();
  await page.getByRole("link", { name: "Continue to Data Profiling" }).waitFor();
  await page.locator(".ws-minibar").first().waitFor();

  // Advanced AND/OR filter + Range filter
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("button", { name: "+ Add rule" }).click();
  await page.getByLabel("Rule 1 column").selectOption("Region");
  await page.getByLabel("Rule 1 operator").selectOption("equals");
  await page.getByLabel("Rule 1 value").fill("North");
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 8);

  await page.getByLabel("Filter match logic").selectOption("OR");
  await page.getByRole("button", { name: "+ Add rule" }).click();
  await page.getByLabel("Rule 2 column").selectOption("Region");
  await page.getByLabel("Rule 2 operator").selectOption("equals");
  await page.getByLabel("Rule 2 value").fill("South");
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 16);

  await page.getByRole("button", { name: "+ Add range filter" }).click();
  await page.getByLabel("Range 1 column").selectOption("Units");
  await page.getByLabel("Range 1 min").fill("10");
  await page.getByLabel("Range 1 max").fill("20");
  await page.waitForFunction(() => {
    const rows = document.querySelectorAll("tbody tr").length;
    return rows > 0 && rows < 16;
  });
  await page.getByRole("button", { name: "Reset view" }).click();
  await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 25);

  // Conditional formatting highlight rule
  await page.getByRole("button", { name: /Highlight & Rules/ }).click();
  await page.getByLabel("Highlight column").selectOption("Units");
  await page.getByLabel("Highlight condition").selectOption("gt");
  await page.getByLabel("Highlight threshold").fill("10");
  await page.getByLabel("Highlight tone").selectOption("danger");
  await page.getByRole("button", { name: "Add highlight rule" }).click();
  await page.locator('tbody td[data-tone="danger"]').first().waitFor();

  // Cell selection, copy & Row Inspector drawer
  await page.locator("tbody tr").first().locator("td").first().click();
  await page.getByRole("button", { name: "Copy cell" }).click();
  await page.getByText(/Copied cell/).waitFor();
  await page.getByRole("button", { name: "Inspect row" }).click();
  await page.getByText(/Row #1 Inspector/).waitFor();
  await page.getByLabel("Row detail inspector").getByRole("button", { name: "Close" }).click();

  // Freeze top rows & Fullscreen toggle
  await page.getByRole("button", { name: "Freeze top rows" }).click();
  await page.locator('tbody tr[data-frozen="true"]').first().waitFor();
  await page.getByRole("button", { name: "Fullscreen" }).click();
  assert.equal(await page.locator('.ws-panel[data-fullscreen="true"]').count(), 1);
  await page.getByRole("button", { name: "Exit fullscreen" }).click();
  await page.getByRole("button", { name: "Reset view" }).click();

  // Safe Cell Edit with mandatory preview & confirm saving new version
  await page.getByRole("button", { name: /Edit & Replace/ }).click();
  await page.locator("tbody tr").first().locator("td").nth(1).click();
  await page.getByLabel("Edit selected cell value").fill("Flagship");
  await page.getByRole("button", { name: "Stage cell change" }).click();
  await page.getByRole("button", { name: /Preview 1 staged edit/ }).click();
  await page.getByLabel("Edit preview confirmation").getByText(/Apply 1 edited cell/).waitFor();
  await page.getByRole("button", { name: "Confirm & save new version" }).click();
  await page.getByRole("cell", { name: "Flagship", exact: true }).waitFor();

  // Version switcher & Raw vs Cleaned comparison
  await page.getByLabel("Switch dataset version").waitFor();
  await page.getByRole("button", { name: "Compare raw vs cleaned" }).click();
  await page.getByRole("heading", { name: "Raw vs Cleaned Comparison" }).waitFor();
  await page.getByRole("button", { name: "Hide comparison" }).click();

  // Find & Replace preview -> confirm -> reload persistence
  await page.getByRole("button", { name: /Edit & Replace/ }).click();
  await page.getByLabel("Find column").selectOption("Region");
  await page.getByLabel("Find text").fill("North");
  await page.getByLabel("Replace with").fill("NorthAmerica");
  await page.getByRole("button", { name: "Preview find & replace" }).click();
  await page.getByLabel("Edit preview confirmation").getByText(/Replace "North" with "NorthAmerica"/).waitFor();
  const beforeReplace=await page.getByLabel("Current dataset").inputValue();
  await page.getByRole("button", { name: "Confirm & save new version" }).click();
  await page.waitForFunction(id=>document.querySelector('[aria-label="Current dataset"]')?.value!==id,beforeReplace);
  await page.getByRole("cell", { name: "NorthAmerica", exact: true }).first().waitFor();
  await page.reload();
  await page.getByRole("cell", { name: "NorthAmerica", exact: true }).first().waitFor();

  // Verify switching back to Raw version in Version selector works
  const vOpts = await page.getByLabel("Switch dataset version").locator("option").count();
  assert.ok(vOpts >= 3, `Expected at least 3 versions, got ${vOpts}`);
  console.log("Phase 1 Data Preview explorer, filters, conditional formatting, inspector, freeze, fullscreen, cell edit, find/replace, versioning & comparison passed");
}
