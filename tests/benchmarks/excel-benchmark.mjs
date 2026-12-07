function buildSyntheticCsv(rows) {
  const lines = new Array(rows + 1);
  lines[0] = "id,region,product,sales,order_date";
  const regions = ["North", "South", "East", "West"];
  const products = ["Ledger", "Planner", "Tracker", "Monitor"];
  for (let i = 1; i <= rows; i++) {
    lines[i] = `${i},${regions[i % 4]},${products[i % 4]},${((i * 37) % 500) + 10},2026-0${(i % 9) + 1}-${String((i % 28) + 1).padStart(2, "0")}`;
  }
  return Buffer.from(lines.join("\n") + "\n");
}

export async function runExcelFirstBenchmarks(page, base) {
  const sizes = [10_000, 100_000, 1_000_000];
  const results = [];
  for (const rows of sizes) {
    const t0 = performance.now();
    const csvBuffer = buildSyntheticCsv(rows);
    const genMs = Math.round(performance.now() - t0);
    await page.goto(base + "/upload");
    const tUpload = performance.now();
    await page.getByLabel("Choose Excel or CSV files").setInputFiles({
      name: `excel-first-${rows}.csv`,
      mimeType: "text/csv",
      buffer: csvBuffer,
    });
    await page.getByRole("button", { name: "Continue to clean", exact: true }).waitFor({ timeout: 120000 });
    const inspectMs = Math.round(performance.now() - tUpload);
    await page.getByRole("button", { name: "Continue to clean", exact: true }).click();
    await page.waitForURL("**/clean", { timeout: 120000 });
    await page.getByRole("link", { name: "Proceed to Cleaned Data", exact: true }).first().click();
    await page.waitForURL("**/preview", { timeout: 120000 });
    const tPreview = performance.now();
    await page.locator(".ss-table tbody td").first().waitFor({ timeout: 120000 });
    const previewMs = Math.round(performance.now() - tPreview);
    await page.getByRole("link", { name: "Proceed to dashboard", exact: true }).click();
    await page.waitForURL("**/dashboard", { timeout: 120000 });
    const tDash = performance.now();
    await page.locator(".bn-metrics .bn-metric").first().waitFor({ timeout: 120000 });
    await page.waitForFunction(() => [...document.querySelectorAll(".ws-chart")].every(c => c.querySelector("svg")), { timeout: 120000 });
    const dashMs = Math.round(performance.now() - tDash);
    const row = { rows, csvMB: +(csvBuffer.byteLength / (1024 * 1024)).toFixed(2), genMs, inspectMs, previewMs, dashMs };
    results.push(row);
    console.log("EXCEL_FIRST_BENCHMARK:", JSON.stringify(row));
  }
  return results;
}
