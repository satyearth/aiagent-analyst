import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    const resolved = specifier.startsWith("./module7-stat-") && !specifier.endsWith(".ts") ? specifier + ".ts" : specifier;
    return next(resolved, context);
  },
});
const { runStat } = await import("../src/lib/data/module7-stat-math.ts");
const { tAbsTail, normalAbsTail, fTail, chiSquareTail, criticalValue } = await import("../src/lib/data/module7-stat-distributions.ts");
hooks.deregister();

const defaults = {
  method: "correlation", field: "x", second: "y", predictors: ["y", "z"], matrix: [],
  alpha: .05, reference: 0, alternative: "two-sided", population: false, allowSample: false,
};
function run(method, rows, extra = {}, columns = ["x", "y", "z"]) {
  return runStat({ settings: { ...defaults, method, ...extra }, columns, rows });
}
function metric(out, label) {
  const value = out.result.rows.find(([key]) => key === label);
  assert.ok(value, "Missing metric: " + label);
  return value[1] === null ? null : Number(value[1]);
}
function near(actual, expected, tolerance = 1e-9) {
  assert.equal(typeof actual, "number");
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);
}

test("t, normal, chi-square and F tails match independent reference cases", () => {
  near(tAbsTail(1, 1), 0.5);
  near(criticalValue(x => tAbsTail(x, 4), 0.05), 2.7764451052);
  near(normalAbsTail(1.959963984540054), 0.05);
  near(chiSquareTail(8, 2), Math.exp(-4));
  near(fTail(27, 2, 6), .001);
});

test("pairwise correlations, average ranks, covariance, constant columns and complete counts", () => {
  const rows = [[1, 20, 3], [2, 10, 3], [3, 10, 3], [4, 0, 3], [null, 5, 3], [5, null, 3]];
  const out = run("correlation", rows, { matrix: ["z"] });
  assert.equal(out.samples, 4);
  near(metric(out, "Pearson r"), -3 / Math.sqrt(10));
  near(metric(out, "Spearman ρ"), -3 / Math.sqrt(10));
  near(metric(out, "Sample covariance"), -10);
  near(metric(out, "OLS slope"), -6);
  assert.deepEqual(out.points.line, [[1, 19], [4, 1]]);
  assert.deepEqual(out.tables[0].result.rows.find(r => r[0] === "x" && r[1] === "z"), ["x", "z", null, null, "0", "5"]);
  near(metric(run("correlation", rows, { population: true }), "Population covariance"), -7.5);
  assert.equal(metric(run("correlation", [[1, 10], [2, 20]]), "Pearson P-value"), null);
});

test("one-sample, paired, pooled and Welch t-tests match analytic contrasts", () => {
  const one = run("oneSample", [[1], [2], [3], [4], [5], [null]]);
  near(metric(one, "t statistic"), Math.sqrt(18));
  const u = Math.sqrt(1 - 4 / 22);
  near(metric(one, "P-value"), 1 - 1.5 * u + 0.5 * u ** 3);
  near(metric(one, "Confidence lower"), 3 - 2.7764451052 / Math.sqrt(2));
  const left = run("oneSample", [[1], [2], [3], [4], [5]], { alternative: "less", reference: 0 });
  near(metric(left, "P-value"), 1 - metric(one, "P-value") / 2);
  const paired = run("paired", [[7, 6], [5, 3], [6, 2], [null, 1]]);
  near(metric(paired, "Estimate"), 7 / 3);
  near(metric(paired, "t statistic"), Math.sqrt(7));
  const grouped = [[1, "A"], [2, "A"], [3, "A"], [5, "B"], [7, "B"], [9, "B"]];
  const pooled = run("independent", grouped);
  const welch = run("welch", grouped);
  near(metric(pooled, "Estimate"), -5);
  near(metric(pooled, "t statistic"), -Math.sqrt(15));
  near(metric(welch, "t statistic"), -Math.sqrt(15));
  near(metric(welch, "Degrees of freedom"), 50 / 17);
  assert.ok(metric(welch, "P-value") > metric(pooled, "P-value"));
});

test("one-way ANOVA and both chi-square tests match known sums and effects", () => {
  const anova = run("anova", Array.from({ length: 9 }, (_, i) => [i + 1, "ABC"[Math.floor(i / 3)]]));
  near(metric(anova, "F statistic"), 27);
  near(metric(anova, "Eta squared"), 0.9);
  near(metric(anova, "P-value"), 0.001);
  const cells = [["A", "C", 30], ["A", "D", 10], ["B", "C", 10], ["B", "D", 30]];
  const chi = run("chiSquare", cells.flatMap(([a, b, count]) => Array.from({ length: count }, () => [a, b])));
  near(metric(chi, "χ² statistic"), 20);
  near(metric(chi, "Cramér’s V"), .5);
  near(metric(chi, "P-value"), 7.744216431e-6);
  const goodness = run("goodness", Array.from({ length: 40 }, (_, i) => [i < 30 ? "A" : "B"]));
  near(metric(goodness, "χ² statistic"), 10);
  near(metric(goodness, "Cohen’s w"), .5);
  assert.equal(metric(run("chiSquare", [["A", "C"], ["B", "D"]]), "P-value"), null);
});

test("both normality tests detect a strongly right-skewed fixture reproducibly", () => {
  const rows = [...Array(25).fill(1), 2, 4, 8, 16, 32].map(n => [n]);
  const jb = run("jarqueBera", rows);
  assert.ok(metric(jb, "Jarque–Bera statistic") > 30);
  near(metric(jb, "P-value"), .0025);
  const ad = run("andersonDarling", rows);
  assert.ok(metric(ad, "Anderson–Darling A²") > 2);
  near(metric(ad, "P-value"), .0025);
  assert.deepEqual(run("andersonDarling", rows), ad);
  const z = run("zScores", [[1], [2], [3], [null]], { population: true });
  near(metric(z, "Population SD"), Math.sqrt(2 / 3));
  near(Math.abs(Number(z.tables[0].result.rows[0][1])), Math.sqrt(1.5));
});

test("simple and multiple OLS recover known coefficients and reject singular designs", () => {
  const residual = [1, -2, 2, -2, 1];
  const simple = run("linear", [-2, -1, 0, 1, 2].map((x, i) => [5 + 2 * x + residual[i], x]));
  const coefficients = simple.tables[0].result.rows;
  near(Number(coefficients[0][1]), 5);
  near(Number(coefficients[1][1]), 2);
  near(metric(simple, "R²"), 40 / 54);
  near(metric(simple, "Model F statistic"), 120 / 14);
  const rows = [-1, 1].flatMap(x => [-1, 1].flatMap(z => [1, -1].map(r => [4 + 3 * x - 2 * z + r, x, z])));
  const multiple = run("multiple", rows);
  assert.deepEqual(multiple.tables[0].result.rows.map(row => Number(row[1])), [4, 3, -2]);
  assert.throws(() => run("multiple", rows.map(([y, x]) => [y, x, 2 * x])), /singular/);
});

test("binary logistic coefficients match grouped odds and handle separation", () => {
  const rows = Array.from({ length: 20 }, (_, i) => [Number(i < 4 || i > 12), Number(i >= 10)]);
  const fit = run("logistic", rows, { predictors: ["y"] });
  const coefs = fit.tables[0].result.rows;
  near(Number(coefs[0][1]), Math.log(4 / 6));
  near(Number(coefs[1][1]), Math.log(3.5));
  near(Number(coefs[1][2]), Math.sqrt(1 / 4 + 1 / 6 + 1 / 7 + 1 / 3));
  near(Number(coefs[1][7]), 3.5);
  assert.throws(() => run("logistic", rows.map((r, i) => [Number(i >= 10), r[1]]), { predictors: ["y"] }), /separation|singular|converge/);
  assert.throws(() => run("logistic", rows.map(r => [r[0] + 2, r[1]]), { predictors: ["y"] }), /0\/1/);
});

test("invalid variables, small samples, constant fields and oversized input fail explicitly", () => {
  assert.throws(() => run("oneSample", [[42], [42]]), /variation/);
  assert.throws(() => run("paired", [[1, null], [null, 2]]), /two complete/);
  assert.throws(() => run("jarqueBera", [[1], [2]]), /eight complete/);
  assert.throws(() => run("correlation", [[1, 2]], { alpha: 0 }), /Significance/);
  assert.throws(() => run("correlation", [[1, 2]], { second: "missing" }), /valid variable/);
  assert.throws(() => run("zScores", Array.from({ length: 12001 }, () => [1])), /limit/);
});
