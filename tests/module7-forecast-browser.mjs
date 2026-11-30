import assert from "node:assert/strict";

export async function verifyModule7ForecastAndScenarios(page, base, commit) {
  const source = ["observed_on,amount"];
  for (let i = 0; i < 18; i++) {
    source.push(String(2022 + Math.floor(i / 12)) + "-" + String(1 + i % 12).padStart(2, "0") + "-01," + (1 + i * 2));
  }
  await page.goto(base + "/workspace/import-data");
  await page.locator('input[type=file]').setInputFiles({
    name: "Module7 monthly forecast.csv", mimeType: "text/csv", buffer: Buffer.from(source.join("\n")),
  });
  await commit();
  await page.goto(base + "/workspace/analytics");
  const tab = label => page.getByRole("tab", { name: label, exact: true }).or(page.getByRole("button", { name: label, exact: true })).first();
  await tab("Forecast").click();
  const forecast = page.getByRole("region", { name: "Forecast", exact: true });
  await forecast.getByLabel("Horizon").fill("2");
  await forecast.getByRole("button", { name: "Run forecast" }).click();
  await forecast.getByRole("img", { name: "Observed history, holdout predictions and future forecast" }).waitFor();
  await forecast.getByText("Historical and forecast values").click();
  const predicted = forecast.getByRole("row").filter({ hasText: "2023-07-01" });
  assert.equal(Number(await predicted.getByRole("cell").nth(3).innerText()), 37);
  await forecast.getByRole("button", { name: "Save forecast settings" }).click();
  await forecast.getByText("Forecast settings saved to this dataset.").waitFor();

  const scenarioTab = tab(/^What.if Analysis$/i);
  await scenarioTab.click();
  const scenario = page.getByRole("region", { name: "What-if analysis", exact: true });
  await scenario.getByLabel("Scenario name").fill("Known equation");
  await scenario.getByLabel("Output formula").fill("input * 3 - 2");
  await scenario.getByLabel("Target output").fill("2");
  await scenario.getByRole("button", { name: "Evaluate scenarios" }).click();
  await scenario.getByText(/Goal seek: input ≈ 1\.333333/).waitFor();
  await scenario.getByText(/Break-even: input ≈ 0\.666666/).waitFor();
  assert.equal(await scenario.getByRole("row").filter({ hasText: "Base" }).getByRole("cell").nth(1).innerText(), "-2");
  await scenario.getByRole("button", { name: "Save scenario" }).click();
  await scenario.getByText("Scenario saved to this dataset.").waitFor();

  await page.reload();
  await tab("Forecast").click();
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some(input =>
    input.labels?.[0]?.textContent === "Horizon" && input.value === "2" && !input.matches(":disabled")));
  assert.equal(await forecast.getByLabel("Horizon").inputValue(), "2");
  await scenarioTab.click();
  await scenario.getByLabel("Saved scenarios").selectOption({ label: "Known equation" });
  assert.equal(await scenario.getByLabel("Output formula").inputValue(), "input * 3 - 2");
  await scenario.getByLabel("Target output").fill("100000");
  await scenario.getByRole("button", { name: "Evaluate scenarios" }).click();
  await scenario.getByText(/No verified solution within/).waitFor();
  console.log("Forecast browser worker, chronological future predictions, saved settings, scenario target and break-even, and saved scenario reopen passed");
}
