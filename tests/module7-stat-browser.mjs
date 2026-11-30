import assert from "node:assert/strict";

export async function verifyModule7Statistics(page, base, commit) {
  await page.goto(base + "/workspace/import-data");
  await page.locator('input[type=file]').setInputFiles({
    name: "Module7 stats.csv", mimeType: "text/csv",
    buffer: Buffer.from("measure,response,constant,group\n1,3,7,A\n2,5,7,A\n3,7,7,A\n4,9,7,B\n5,11,7,B\n,13,7,B"),
  });
  await commit();
  await page.goto(base + "/workspace/analytics");
  await page.getByRole("tab", { name: "Statistical Analysis", exact: true }).or(page.getByRole("button", { name: "Statistical Analysis", exact: true })).first().click();
  const stat = page.getByRole("region", { name: "Statistical analysis" });
  await stat.getByLabel("Variable", { exact: true }).selectOption("measure");
  await stat.getByLabel("Second variable").selectOption("response");
  await stat.getByRole("button", { name: "Run statistics" }).click();
  const matrix = stat.getByRole("region", { name: "Interactive correlation matrix" });
  await matrix.waitFor();
  const pearson = stat.getByRole("row", { name: /^Pearson r / }).getByRole("cell").last();
  assert.equal(await pearson.innerText(), "1");
  await stat.getByRole("img", { name: "response versus measure scatter plot" }).waitFor();
  await matrix.getByRole("button", { name: /^measure and constant/ }).click();
  await stat.getByText(/Pearson correlation is undefined/).waitFor();
  await stat.getByLabel("Analysis method").selectOption("oneSample");
  await stat.getByLabel("Variable", { exact: true }).selectOption("measure");
  await stat.getByRole("button", { name: "Run statistics" }).click();
  await stat.getByRole("heading", { name: "One-sample t-test results" }).waitFor();
  const p = Number(await stat.getByRole("row", { name: /^P-value / }).getByRole("cell").last().innerText());
  assert.ok(Math.abs(p - .0132355995637) < 1e-10);
  console.log("Module 7 DuckDB input, worker inference, matrix drill, pair counts and scatter passed");
}
