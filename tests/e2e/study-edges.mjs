import assert from "node:assert/strict";

// Reference values computed independently with scipy 1.15.3 / numpy 2.2.6 on the same inputs.
const NL = String.fromCharCode(10);
const CSV = [
  "record,amount,group,month,predictor,constant,category",
  "r1,,A,2023-01-15,1,5,x",
  "r2,10,A,2023-02-15,2,5,x",
  "r3,20,B,2023-03-15,3,5,y",
  "r4,,B,2023-04-15,4,5,y",
  "r5,30,A,2024-05-15,5,5,x",
  "r6,40,B,2024-06-15,6,5,y",
  "",
].join(NL);

export async function verifyStudyEdges(page, base) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const alert = () => page.locator("main [role=alert]").first();
  async function attach(name, text) {
    const chooser = page.waitForEvent("filechooser");
    await button("Attach").click();
    await (await chooser).setFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) });
    await button("Show schema").waitFor({ timeout: 60000 });
  }
  await page.goto(base);
  await page.waitForFunction(() => document.querySelector("[aria-label=Dataset]:enabled"));
  await attach("edges.csv", CSV);

  async function study(method, fields, extra = {}) {
    await button("Data tools").click();
    await dialog.getByLabel("Method").selectOption(method);
    for (const [i, field] of fields.entries())
      await dialog.locator("select[name=field]").nth(i).selectOption(field);
    for (const [label, value] of Object.entries(extra)) await dialog.getByLabel(label).fill(value);
    const count = await page.getByRole("article").count();
    await button("Run locally").click();
    const article = page.getByRole("article").nth(count);
    await article.or(alert()).first().waitFor();
    if (await alert().count()) return { error: await alert().innerText() };
    const cells = await article.locator("tbody td").allTextContents();
    return { cells, article };
  }
  const metric = (cells, key) => Number(cells[cells.indexOf(key) + 1]);
  const closeTo = (actual, expected, tolerance = 1e-6) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, actual + " vs " + expected);

  const dist = await study("Distribution", ["amount"]);
  assert.ok(!dist.error);
  closeTo(metric(dist.cells, "n"), 4, 0);
  closeTo(metric(dist.cells, "excluded"), 2, 0);
  closeTo(metric(dist.cells, "mean"), 25);
  closeTo(metric(dist.cells, "median"), 25);
  closeTo(metric(dist.cells, "sample_variance"), 166.66666666666666);
  closeTo(metric(dist.cells, "sample_sd"), 12.909944487358056);
  closeTo(metric(dist.cells, "p25"), 17.5);
  closeTo(metric(dist.cells, "p75"), 32.5);
  closeTo(metric(dist.cells, "skew"), 0);
  // skew/excess_kurtosis use bias-corrected sample definitions (scipy bias=False), matching DuckDB.
  closeTo(metric(dist.cells, "excess_kurtosis"), -1.2);

  const t = await study("One-sample t", ["amount"], { "Null mean": "0" });
  closeTo(metric(t.cells, "n"), 4, 0);
  closeTo(metric(t.cells, "Excluded"), 2, 0);
  closeTo(metric(t.cells, "t"), 3.872983346207417);
  closeTo(metric(t.cells, "p"), 0.030466291662170977);
  closeTo(metric(t.cells, "lower95"), 4.457397432391211);
  closeTo(metric(t.cells, "upper95"), 45.54260256760879);
  closeTo(metric(t.cells, "Sample mean (n=4)"), 25);

  const welch = await study("Welch A/B", ["amount", "group"]);
  closeTo(metric(welch.cells, "t"), -0.7071067811865475);
  closeTo(metric(welch.cells, "df"), 2);
  closeTo(metric(welch.cells, "p"), 0.5527864045000421);
  closeTo(metric(welch.cells, "estimate"), -10);

  const anova = await study("ANOVA", ["amount", "group"]);
  closeTo(metric(anova.cells, "F"), 0.5);
  closeTo(metric(anova.cells, "p"), 0.5527864045000421);
  closeTo(metric(anova.cells, "etaSquared"), 0.2);

  const regression = await study("Linear regression", ["amount", "predictor"]);
  const headers = await regression.article.locator("thead th").allTextContents();
  const column = (key) => Number(regression.cells[headers.indexOf(key)]);
  closeTo(column("n"), 4, 0);
  closeTo(column("slope"), 7);
  closeTo(column("intercept"), -3);
  closeTo(column("r_squared"), 0.98);
  closeTo(column("pearson_r"), 0.9899494936611665);

  const totals = await study("Totals by group", ["amount", "group"]);
  const grouped = {};
  for (let i = 0; i < totals.cells.length; i += 2) grouped[totals.cells[i]] = Number(totals.cells[i + 1]);
  assert.deepEqual(grouped, { A: 40, B: 60 });

  const frequencies = await study("Frequencies", ["category"]);
  const freq = {};
  for (let i = 0; i < frequencies.cells.length; i += 3)
    freq[frequencies.cells[i]] = [Number(frequencies.cells[i + 1]), Number(frequencies.cells[i + 2])];
  assert.deepEqual(freq, { x: [3, 50], y: [3, 50] });

  const errors = [
    ["Linear regression", ["amount", "constant"], /variation in both fields/],
    ["Linear regression", ["constant", "predictor"], /variation in both fields/],
    ["One-sample t", ["constant"], /standard error must be positive/],
    ["Chi-square", ["category", "group"], /below five/],
    ["Seasonality", ["amount", "constant"], /date or timestamp/],
    ["One-sample t", ["category"], /numeric/],
    ["Seasonality", ["amount", "month"], /24 consecutive complete months/],
    ["Monthly churn", ["record", "month"], /no missing months/],
    ["Monthly forecast", ["amount", "month"], /missing months/],
  ];
  for (const [method, fields, pattern] of errors) {
    const outcome = await study(method, fields, method === "One-sample t" ? { "Null mean": "0" } : {});
    assert.ok(outcome.error, method + " should fail");
    assert.match(outcome.error, pattern, method);
    console.log("PASS edge", method);
  }

  await page.getByRole("button", { name: /New chat/ }).click();
  await attach(
    "sparse.csv",
    "month,total" +
      NL +
      Array.from({ length: 5 }, (_, i) => "2024-0" + (i + 1) + "-01," + (i + 1) * 10).join(NL) +
      NL,
  );
  const short = await study("Monthly forecast", ["total", "month"]);
  assert.match(short.error ?? "", /at least nine consecutive/);
  console.log("PASS insufficient observations");
}
