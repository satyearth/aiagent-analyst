import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

export async function verifyAnalyst(page, base) {
  const capture = async (name) => {
    if (!process.env.ANALYST_PREVIEW) return;
    await mkdir(process.env.ANALYST_PREVIEW, { recursive: true });
    await page.screenshot({ path: process.env.ANALYST_PREVIEW + "/" + name + ".png" });
  };
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector("[aria-label=Dataset]:enabled"));
  await page.locator(".chat-composer").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await capture("workspace");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const attach = async (name, text) => {
    await page
      .locator("input[type=file]")
      .setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
    await page.getByRole("button", { name: "Show schema", exact: true }).waitFor({ timeout: 60000 });
  };
  const ask = async (text) => {
    await page.getByLabel("Question", { exact: true }).fill(text);
    await button("Send question").click();
  };
  await attach("sales.json", '[{"region":"West","sales":121},{"region":"East","sales":344}]');
  await ask("SELECT sum(sales) AS total FROM dataset");
  await page.getByText("465", { exact: true }).first().waitFor();
  await capture("query");
  await ask("chart total sales by region");
  await page.getByText("344", { exact: true }).first().waitFor();
  await page.locator("article .ws-chart svg text").filter({ hasText: "East" }).first().waitFor();
  if (process.env.ANALYST_PREVIEW) {
    await page.setViewportSize({ width: 1280, height: 1100 });
    await page.getByLabel("Export result").last().scrollIntoViewIfNeeded();
    await capture("chart");
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  for (const format of ["json", "csv", "xlsx", "png"]) {
    const pending = page.waitForEvent("download");
    await page.getByLabel("Export result").last().selectOption(format);
    const file = await pending;
    assert.equal(file.suggestedFilename(), "Analyst." + format);
    assert.equal(await file.failure(), null);
  }
  await page.reload();
  await page.getByText("465", { exact: true }).first().waitFor();
  await page.getByRole("button", { name: /New chat/ }).click();
  await attach("other.tsv", "region\tsales\nWest\t300\nEast\t600\n");
  await ask("SELECT sum(sales) AS other FROM dataset");
  await page.getByText("900", { exact: true }).first().waitFor();
  assert.equal(await page.getByText("465", { exact: true }).count(), 0);
  await button("Toggle theme").click();
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector(".chat-shell header select")).backgroundColor === "rgb(28, 27, 25)",
  );
  await capture("dark");
  await page.setViewportSize({ width: 390, height: 844 });
  await capture("mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await button("Open sidebar").click();
  await page
    .getByRole("navigation")
    .getByText(/AS total/)
    .click();
  await page.getByText("465", { exact: true }).first().waitFor();
  assert.equal(await page.getByText("900", { exact: true }).count(), 0);
  await page.setViewportSize({ width: 1280, height: 841 });
  await button("Data tools").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Measure").selectOption("sales");
  await button("Run locally").click();
  await page.getByText("232.5", { exact: true }).first().waitFor();
  await button("Data tools").click();
  await button("Transform").click();
  await dialog.getByLabel("Formula").fill("sales * 2");
  page.once("dialog", (prompt) => prompt.accept());
  await button("Preview changes").click();
  await page.getByText(/Saved a child version/).waitFor();
  await ask("SELECT sum(Result) AS doubled FROM dataset");
  await page.getByText("930", { exact: true }).first().waitFor();
  await page.getByRole("button", { name: "Pin", exact: true }).last().click();
  await button("Pinned results").click();
  assert.equal(await page.getByRole("article").count(), 1);
  await page.reload();
  await button("Pinned results").click();
  await page.getByText("930", { exact: true }).first().waitFor();

  await page.getByRole("button", { name: /New chat/ }).click();
  const data = Array.from({ length: 24 }, (_, i) => ({
    customer: "00" + ((i % 2) + 1),
    amount: i + 1,
    channel: Math.floor(i / 2) % 2 === 0 ? "Shop" : "Online",
    month: new Date(Date.UTC(2024, i, 1)).toISOString().slice(0, 10),
    outcome: 3 + 2 * (i + 1) + 5 * (Math.floor(i / 2) + 1),
    stage: Math.floor(i / 2) + 1,
    day: "2025-" + String(Math.floor(i / 2) + 1).padStart(2, "0") + "-01",
  }));
  await attach("transactions.jsonl", data.map((row) => JSON.stringify(row)).join("\n"));
  await ask("SELECT customer FROM dataset LIMIT 1");
  await page.getByText("001", { exact: true }).first().waitFor();
  const studies = [
    ["Multiple regression", "outcome", "amount", "stage"],
    ["Distribution", "amount"],
    ["Frequencies", "customer"],
    ["Observed lifetime value", "amount", "customer", "day"],
    ["Correlation matrix"],
    ["One-sample t", "amount"],
    ["One-sample Z", "amount"],
    ["ANOVA", "amount", "customer"],
    ["Chi-square", "customer", "channel"],
    ["Totals by group", "amount", "customer"],
    ["Monthly growth", "amount", "day"],
    ["Quarterly growth", "amount", "day"],
    ["Annual growth", "amount", "month"],
    ["Seasonality", "amount", "month"],
    ["Market baskets", "stage", "customer"],
    ["Anomalies", "amount", "customer"],
    ["Monthly forecast", "amount", "day"],
    ["Cohort retention", "customer", "day"],
    ["Monthly churn", "customer", "day"],
    ["Conversion funnel", "customer", "stage", "day"],
    ["Customer RFM", "amount", "customer", "day"],
    ["Histogram", "amount"],
    ["Box plot", "amount", "customer"],
    ["Welch A/B", "amount", "customer"],
    ["Linear regression", "amount", "stage"],
    ["Pareto", "amount", "customer"],
  ];
  for (const [method, ...fields] of studies) {
    await button("Data tools").click();
    await dialog.getByLabel("Method").selectOption(method);
    for (const [i, field] of fields.entries())
      await dialog.locator("select[name=field]").nth(i).selectOption(field);
    if (method === "One-sample Z") await dialog.getByLabel("Population standard deviation").fill("2");
    const count = await page.getByRole("article").count();
    await button("Run locally").click();
    await page.getByRole("article").nth(count).or(page.locator("main [role=alert]")).first().waitFor();
    assert.equal(
      await page
        .locator("main [role=alert]")
        .first()
        .textContent({ timeout: 100 })
        .catch(() => ""),
      "",
      method,
    );
    const article = page.getByRole("article").nth(count);
    await article.waitFor();
    if (method === "Distribution") {
      const cells = await article.locator("tbody td").allTextContents();
      assert.equal(Number(cells[cells.indexOf("mean") + 1]), 12.5);
      assert.equal(Number(cells[cells.indexOf("sample_variance") + 1]), 50);
    }
    if (method === "Market baskets")
      assert.deepEqual(await article.locator("tbody td").allTextContents(), ["001", "002", "12"]);
    if (method === "Seasonality")
      assert.equal(Number(await article.locator("tbody td").nth(1).textContent()), 7);
    if (method === "Multiple regression") {
      const estimates = (await article.locator("tbody td").allTextContents()).map(Number);
      assert.equal(estimates[0], 24);
      for (const [i, value] of [3, 2, 5, 1, 0].entries())
        assert.ok(Math.abs(estimates[i + 1] - value) < 1e-8);
    }
  }
  await page.getByRole("button", { name: /New chat/ }).click();
  await attach("cities.csv", "city,latitude,longitude,sales\nDelhi,28.61,77.2,100\nMumbai,19.07,72.87,150\n");
  await ask("SELECT city, latitude, longitude FROM dataset");
  await page.getByLabel("Chart type").last().selectOption("map");
  await page.getByRole("img", { name: "map chart" }).locator("svg path").first().waitFor();
  await capture("map");
  await ask("dashboard");
  await button("Refresh as new snapshot").waitFor();
  await ask("report");
  await page.getByRole("button", { name: "Refresh as new snapshot" }).nth(1).waitFor();
  await page.reload();
  await button("Pinned results").click();
  await page.getByRole("article").nth(1).waitFor();
  assert.equal(await page.getByRole("article").count(), 2);
  const metrics = page.getByRole("article").locator("table").first();
  assert.deepEqual(
    await metrics.locator("td").allTextContents(),
    await page.getByRole("article").nth(1).locator("table").first().locator("td").allTextContents(),
  );
  await page.goto(base + "/settings#providers");
  await page.locator("#providers").scrollIntoViewIfNeeded();
  await capture("settings");
  await page.getByLabel(/Include conversations/).check();
  const download = page.waitForEvent("download");
  await button("Download backup").click();
  const file = await download;
  await page.getByLabel("Restore backup file").setInputFiles(await file.path());
  await page.getByText(/Restored .* locally/).waitFor();
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector("[aria-label=Dataset]:enabled"));
  const entries = page.getByRole("navigation").getByText(/SELECT city/);
  await entries.nth(1).waitFor();
  assert.equal(await entries.count(), 2);
  await entries.first().click();
  await page
    .getByText(/Imported · Offline/)
    .first()
    .waitFor({ state: "attached" });
  await ask("SELECT sum(sales) AS total FROM dataset");
  await page.getByRole("article").nth(3).getByText("250", { exact: true }).waitFor();
}
