import { chiSquareTail, criticalValue, fTail, normalAbsTail, tAbsTail } from "./module7-stat-distributions";
import { fitRegression } from "./module7-stat-regression";
import type { StatCell, StatInput, StatOutput } from "./module7-stat-types";

type Metric = [string, string | number | null];
type Pair = [number, number];
const format = (value: Metric[1]) => typeof value === "number"
  ? Number.isFinite(value) ? String(Number(value.toPrecision(12))) : null
  : value;
const table = (columns: string[], rows: StatCell[][]) => ({ columns, rows: rows.map(r => r.map(format)) });
const sizeLimit = 12000;
export const statSampleLimit = sizeLimit;

function summary(values: number[]) {
  let mean = 0;
  let m2 = 0;
  for (const [i, value] of values.entries()) {
    const delta = value - mean;
    mean += delta / (i + 1);
    m2 += delta * (value - mean);
  }
  if (!Number.isFinite(mean) || !Number.isFinite(m2)) throw Error("The selected values exceed the supported numeric range.");
  return { mean, m2, n: values.length, variance: values.length >= 2 ? m2 / (values.length - 1) : NaN };
}

function inference(p: number | null, alpha: number) {
  if (p === null) return "The estimate can be shown, but the data do not support an inferential decision.";
  return p < alpha ? "The data provide evidence against the stated null hypothesis at the selected significance level."
    : "The data do not provide sufficient evidence to reject the stated null hypothesis at the selected significance level.";
}

function outcome(
  samples: number, metrics: Metric[], assumptions: string, limitations: string, interpretation: string,
  extra: Pick<StatOutput, "tables" | "points"> = {},
): StatOutput {
  return { samples, result: table(["Statistic", "Value"], metrics), assumptions, limitations, interpretation, ...extra };
}

function ranks(values: number[]): number[] {
  const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
  const ranked = Array.from({ length: values.length }, () => 0);
  for (let from = 0; from < order.length;) {
    let to = from + 1;
    while (to < order.length && values[order[from]] === values[order[to]]) to++;
    for (let i = from; i < to; i++) ranked[order[i]] = (from + to + 1) / 2;
    from = to;
  }
  return ranked;
}

function association(pairs: Pair[], population: boolean) {
  const x = pairs.map(pair => pair[0]);
  const y = pairs.map(pair => pair[1]);
  if (pairs.length < 2) return { r: null, rho: null, covariance: null, slope: null, xMean: null, yMean: null, n: pairs.length };
  function coMoment(a: number[], b: number[]) {
    const left = summary(a), right = summary(b);
    const cross = a.reduce((sum, value, i) => sum + (value - left.mean) * (b[i] - right.mean), 0);
    const root = Math.sqrt(left.m2) * Math.sqrt(right.m2);
    return { left, right, cross, r: root > 0 && Number.isFinite(root) ? Math.max(-1, Math.min(1, cross / root)) : null };
  }
  const raw = coMoment(x, y);
  const rho = raw.r === null ? null : coMoment(ranks(x), ranks(y)).r;
  return {
    r: raw.r, rho, covariance: raw.cross / (pairs.length - Number(!population)),
    slope: raw.r === null ? null : raw.cross / raw.left.m2, xMean: raw.left.mean, yMean: raw.right.mean, n: pairs.length,
  };
}

function plot(pairs: Pair[], x: string, y: string, slope: number | null, xMean: number | null, yMean: number | null) {
  let lo = Infinity, hi = -Infinity;
  for (const [value] of pairs) { lo = Math.min(lo, value); hi = Math.max(hi, value); }
  const line: NonNullable<StatOutput["points"]>["line"] =
    slope === null || xMean === null || yMean === null ? undefined : [[lo, yMean + slope * (lo - xMean)], [hi, yMean + slope * (hi - xMean)]];
  const step = Math.max(1, Math.ceil(pairs.length / 500));
  return { x, y, rows: pairs.filter((_, i) => i % step === 0), line };
}

function tTest(diff: number, se: number, df: number, effect: number, effectName: string, samples: number,
  nullText: string, alternativeText: string, assumptions: string, labels: Metric[], settings: StatInput["settings"]) {
  if (!(se > 0 && Number.isFinite(se) && Number.isFinite(df))) throw Error("There is insufficient variation to compute this t-test.");
  const t = diff / se;
  const tail = tAbsTail(t, df);
  const { alpha, alternative } = settings;
  const p = alternative === "two-sided" ? tail :
    (alternative === "less" && t <= 0) || (alternative === "greater" && t >= 0) ? tail / 2 : 1 - tail / 2;
  const critical = criticalValue(value => tAbsTail(value, df), alternative === "two-sided" ? alpha : 2 * alpha);
  const center = diff + settings.reference;
  const lower = alternative === "less" ? "Unbounded" : center - se * critical;
  const upper = alternative === "greater" ? "Unbounded" : center + se * critical;
  return outcome(samples, [
    ...labels, ["Null hypothesis", nullText], ["Alternative hypothesis", alternativeText], ["Sample size", samples],
    ["Estimate", center], ["Standard error", se], ["t statistic", t], ["Degrees of freedom", df], ["P-value", p],
    ["Significance level", alpha], ["Confidence level", 1 - alpha], ["Confidence lower", lower], ["Confidence upper", upper],
    [effectName, effect],
  ], assumptions, "Missing or non-finite values are excluded. Extreme observations and nonrepresentative sampling can distort the result.",
  inference(p, alpha));
}

function normality(values: number[], method: "jarqueBera" | "andersonDarling") {
  const stats = summary(values);
  if (!(stats.m2 > 0)) throw Error("A constant field cannot be tested for normality.");
  const scale = Math.sqrt(stats.m2 / values.length);
  const z = values.map(value => (value - stats.mean) / scale);
  if (method === "jarqueBera") {
    const skew = z.reduce((s, v) => s + v ** 3, 0) / z.length;
    const excess = z.reduce((s, v) => s + v ** 4, 0) / z.length - 3;
    return { statistic: z.length / 6 * (skew * skew + excess * excess / 4), skew, excess };
  }
  z.sort((a, b) => a - b);
  // Log of the normal CDF via its direct tail avoids subtracting nearly equal values.
  const logCdf = (x: number) => {
    const tail = normalAbsTail(x) / 2;
    return x < 0 ? Math.log(Math.max(Number.MIN_VALUE, tail)) : Math.log1p(-tail);
  };
  const statistic = -z.length - z.reduce((s, value, i) => s + (2 * i + 1) * (logCdf(value) + logCdf(-z[z.length - 1 - i])), 0) / z.length;
  return { statistic };
}

function normalPValue(n: number, observed: number, method: "jarqueBera" | "andersonDarling") {
  if (n >= 2000 && method === "jarqueBera") return { p: chiSquareTail(observed, 2), label: "Approximate chi-square reference (2 degrees of freedom)." };
  // Mulberry32 and Box–Muller give a reproducible calibrated test of the fitted normal model.
  let state = 0x7a32e39b;
  const uniform = () => {
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), 1 | state);
    bits = (bits + Math.imul(bits ^ (bits >>> 7), 61 | bits)) ^ bits;
    return (((bits ^ (bits >>> 14)) >>> 0) + 0.5) / 4294967296;
  };
  const simulations = 399;
  let extreme = 0;
  for (let simulation = 0; simulation < simulations; simulation++) {
    const sample = Array<number>(n);
    for (let i = 0; i < sample.length; i += 2) {
      const radius = Math.sqrt(-2 * Math.log(uniform()));
      const angle = 2 * Math.PI * uniform();
      sample[i] = radius * Math.cos(angle);
      if (i + 1 < sample.length) sample[i + 1] = radius * Math.sin(angle);
    }
    if (normality(sample, method).statistic >= observed) extreme++;
  }
  return { p: (extreme + 1) / (simulations + 1), label: "Reproducible Monte Carlo p-value (399 normal draws at the same sample size). The p-value resolution is 0.0025." };
}

function groups(values: [number, string][]) {
  const byLabel = new Map<string, number[]>();
  for (const [value, label] of values) {
    const items = byLabel.get(label) ?? [];
    if (!byLabel.has(label)) {
      if (byLabel.size >= 20) throw Error("Use a grouping field with at most 20 observed levels.");
      byLabel.set(label, items);
    }
    items.push(value);
  }
  return [...byLabel.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
}

export function runStat({ settings, columns, rows }: StatInput): StatOutput {
  const { method, field, second, alpha, reference, alternative, population } = settings;
  if (!Number.isFinite(alpha) || alpha < 0.001 || alpha > 0.2) throw Error("Significance level must be between 0.001 and 0.2.");
  if (!Number.isFinite(reference)) throw Error("Enter a finite reference value.");
  if (rows.length > sizeLimit) throw Error("Statistical input exceeds the row limit.");
  const index = (key: string) => {
    const i = columns.indexOf(key);
    if (i < 0) throw Error("Choose a valid variable.");
    return i;
  };
  const first = index(field);
  const number = (v: StatCell) => typeof v === "number" && Number.isFinite(v);
  const pure = (i: number) => rows.flatMap(row => number(row[i]) ? [row[i] as number] : []);
  const paired = (a: number, b: number): Pair[] => rows.flatMap(row => number(row[a]) && number(row[b]) ? [[row[a] as number, row[b] as number] as Pair] : []);
  const complete = pure(first);
  const contrast = alternative === "less" ? "<" : alternative === "greater" ? ">" : "≠";

  if (method === "correlation") {
    const keys = [...new Set([field, second, ...settings.matrix])].slice(0, 6);
    if (field === second || keys.length < 2) throw Error("Choose two distinct numeric variables.");
    const pairs = paired(first, index(second));
    const cell = association(pairs, population);
    const matrixRows: StatCell[][] = [];
    for (let i = 0; i < keys.length; i++) {
      for (let j = i; j < keys.length; j++) {
        const a = keys[i], b = keys[j];
        const fit = association(paired(index(a), index(b)), population);
        matrixRows.push([a, b, fit.r, fit.rho, fit.covariance, fit.n]);
        if (i !== j) matrixRows.push([b, a, fit.r, fit.rho, fit.covariance, fit.n]);
      }
    }
    let lower: number | null = null, upper: number | null = null, p: number | null = null;
    if (cell.r !== null && cell.n > 2) {
      if (Math.abs(cell.r) < 1) {
        p = tAbsTail(cell.r * Math.sqrt((cell.n - 2) / (1 - cell.r ** 2)), cell.n - 2);
        if (cell.n > 3) {
          const center = Math.atanh(cell.r);
          const margin = criticalValue(normalAbsTail, alpha) / Math.sqrt(cell.n - 3);
          lower = Math.tanh(center - margin);
          upper = Math.tanh(center + margin);
        }
      }
    }
    const relationship = cell.r === null ? "Pearson correlation is undefined with fewer than two complete pairs or a constant column."
      : Math.abs(cell.r) >= 0.7 ? "The selected pair shows a strong " + (cell.r > 0 ? "positive" : "negative") + " linear association."
        : "The selected pair falls below the strong linear association threshold (|r| ≥ 0.7).";
    return outcome(cell.n, [
      ["X variable", field], ["Y variable", second], ["Complete pairs", cell.n], ["Pearson r", cell.r], ["Spearman ρ", cell.rho],
      [population ? "Population covariance" : "Sample covariance", cell.covariance],
      ["OLS slope", cell.slope], ["Null hypothesis", "Population Pearson correlation is zero"],
      ["Alternative hypothesis", "Population Pearson correlation differs from zero"], ["Pearson P-value", p],
      ["Significance level", alpha], ["Pearson confidence level", 1 - alpha],
      ["Pearson confidence lower (Fisher z)", lower], ["Pearson confidence upper (Fisher z)", upper],
    ], "Pearson measures linear association, while Spearman measures monotonic association using average ranks for ties. Pearson inference assumes independent, approximately bivariate-normal pairs.",
    "Each matrix pair is calculated on its own complete finite records. Intervals apply to Pearson only and are undefined at a perfect correlation or with fewer than four pairs. The scatter shows up to 500 analyzed pairs.",
    relationship + " Association alone cannot establish cause and effect.",
    {
      tables: [
        { title: "Correlation matrix values", result: table(["X", "Y", "Pearson r", "Spearman ρ", "Covariance", "Complete pairs"], matrixRows) },
        { title: "Supporting records (up to 100 pairs)", result: table([field, second], pairs.slice(0, 100)) },
      ],
      ...(pairs.length ? { points: plot(pairs, field, second, cell.slope, cell.xMean, cell.yMean) } : {}),
    });
  }

  if (method === "linear" || method === "multiple" || method === "logistic") {
    const predictors = method === "linear" ? [second] : settings.predictors;
    if (new Set(predictors).size !== predictors.length || predictors.includes(field)) throw Error("Choose distinct predictors and a separate outcome.");
    if (method === "multiple" && predictors.length < 2) throw Error("Multiple regression needs at least two predictors.");
    const indexes = predictors.map(index);
    const y: number[] = [], x: number[][] = [];
    for (const row of rows) {
      if (!number(row[first]) || indexes.some(i => !number(row[i]))) continue;
      y.push(row[first] as number);
      x.push(indexes.map(i => row[i] as number));
    }
    const logistic = method === "logistic";
    const fit = fitRegression(y, x, alpha, logistic);
    const details = fit.rows.map((coef, i) => [i === 0 ? "Intercept" : predictors[i - 1], coef.coefficient, coef.se,
      coef.stat, coef.p, coef.lower, coef.upper, logistic ? Math.exp(coef.coefficient) : null]);
    const line = method === "linear" ? plot(x.map((r, i) => [r[0], y[i]]), second, field,
      fit.rows[1].coefficient, summary(x.map(row => row[0])).mean, summary(y).mean) : undefined;
    return outcome(y.length, [
      ["Outcome", field], ["Predictors", predictors.join(", ")], ["Sample size", y.length],
      ["Null hypothesis", "All non-intercept coefficients equal zero"], ["Alternative hypothesis", "At least one non-intercept coefficient differs from zero"],
      [logistic ? "Likelihood ratio χ²" : "Model F statistic", fit.score], ["Model degrees of freedom", predictors.length],
      ...(!logistic ? [["Residual degrees of freedom", fit.df] as Metric] : []),
      ["P-value", fit.pValue], ["Significance level", alpha], ["Coefficient confidence level", 1 - alpha],
      [logistic ? "McFadden pseudo-R²" : "R²", fit.effect], [logistic ? "Residual deviance" : "Residual SD", fit.fit],
    ], logistic
      ? "Observations are independent. The outcome has two classes (0/1) and the predictors are linear on the log-odds scale without separation."
      : "Observations are independent. The mean response is linear in the predictors, residuals have equal variance, and classical intervals assume normal errors.",
    "Coefficients are in original units. Estimates and model-fit statistics describe the selected complete cases. " + fit.note,
    inference(fit.pValue, alpha), {
      tables: [{ title: "Coefficients and confidence intervals", result: table(
        ["Term", "Coefficient", "SE", logistic ? "z" : "t", "P-value", "Confidence lower", "Confidence upper", ...(logistic ? ["Odds ratio"] : [])],
        logistic ? details : details.map(row => row.slice(0, -1)),
      ) }], points: line,
    });
  }

  if (method === "chiSquare" || method === "goodness") {
    if (method === "chiSquare" && field === second) throw Error("Choose two distinct categorical variables.");
    const other = method === "chiSquare" ? index(second) : first;
    const cells = new Map<string, Map<string, number>>();
    const columns = new Map<string, number>();
    let n = 0;
    for (const row of rows) {
      const a = row[first], b = row[other];
      if (typeof a !== "string" || !a.trim() || typeof b !== "string" || !b.trim()) continue;
      const counts = cells.get(a) ?? new Map<string, number>();
      cells.set(a, counts);
      counts.set(b, (counts.get(b) ?? 0) + 1);
      columns.set(b, (columns.get(b) ?? 0) + 1);
      if (cells.size > 20 || columns.size > 20) throw Error("Choose categories with at most 20 levels per variable.");
      n++;
    }
    const goodness = method === "goodness";
    if (cells.size < 2 || columns.size < 2) throw Error("Each selected categorical variable needs at least two observed levels.");
    const rowsOut: StatCell[][] = [];
    let statistic = 0, small = 0, belowOne = 0;
    for (const [category, counts] of cells) {
      const rowCount = [...counts.values()].reduce((a, b) => a + b, 0);
      const peers = goodness ? ["Equal proportions"] : [...columns.keys()].sort();
      for (const peer of peers) {
        const observed = goodness ? rowCount : counts.get(peer) ?? 0;
        const expected = goodness ? n / cells.size : rowCount * columns.get(peer)! / n;
        const component = (observed - expected) ** 2 / expected;
        statistic += component;
        if (expected < 5) small++;
        if (expected < 1) belowOne++;
        rowsOut.push([category, peer, observed, expected, component]);
      }
    }
    const df = (cells.size - 1) * (goodness ? 1 : columns.size - 1);
    const weak = belowOne > 0 || small / rowsOut.length > 0.2 || (goodness && small > 0);
    const p = weak ? null : chiSquareTail(statistic, df);
    const nullText = goodness ? "All observed categories have equal expected proportions" : "The categorical variables are independent";
    return outcome(n, [
      ["Variables", goodness ? field : field + " and " + second], ["Null hypothesis", nullText],
      ["Alternative hypothesis", goodness ? "At least one proportion differs" : "The variables are associated"],
      ["Sample size", n], ["χ² statistic", statistic], ["Degrees of freedom", df],
      ["P-value", p], ["Significance level", alpha],
      [goodness ? "Cohen’s w" : "Cramér’s V", Math.sqrt(statistic / (n * (goodness ? 1 : Math.min(cells.size, columns.size) - 1)))],
    ], "Rows are independent, each row contributes to one mutually exclusive cell, and expected cell counts are sufficiently large.",
    weak ? "Sparse expected counts make the chi-square approximation unreliable. The p-value is withheld."
      : "The chi-square p-value is asymptotic. The omnibus statistic does not identify which categories differ.",
    inference(p, alpha), { tables: [{ title: "Observed and expected frequencies", result: table([field, goodness ? "Reference" : second, "Observed", "Expected", "χ² contribution"], rowsOut) }] });
  }

  if (method === "independent" || method === "welch" || method === "anova") {
    if (field === second) throw Error("Choose separate outcome and grouping variables.");
    const group = index(second);
    const levels = groups(rows.flatMap(r => {
      const label = r[group], value = r[first];
      return number(value) && typeof label === "string" && label.trim() ? [[value as number, label] as [number, string]] : [];
    }));
    if (levels.length < 2 || levels.some(([, values]) => values.length < 2)) throw Error("Each of at least two groups needs two valid numeric observations.");
    const n = levels.reduce((total, [, values]) => total + values.length, 0);
    const summarized = levels.map(([label, values]) => ({ label, ...summary(values) }));
    if (method === "anova") {
      const mean = summarized.reduce((s, g) => s + g.mean * (g.n / n), 0);
      const between = summarized.reduce((s, g) => s + g.n * (g.mean - mean) ** 2, 0);
      const within = summarized.reduce((s, g) => s + g.m2, 0);
      if (!(within > 0)) throw Error("Within-group variance must be greater than zero for ANOVA.");
      const df1 = levels.length - 1;
      const df2 = n - levels.length;
      const sd = Math.sqrt(within / df2);
      const f = (between / df1) / (within / df2);
      const p = fTail(f, df1, df2);
      const critical = criticalValue(x => tAbsTail(x, df2), alpha);
      return outcome(n, [
        ["Variables", field + " grouped by " + second], ["Null hypothesis", "All group means are equal"],
        ["Alternative hypothesis", "At least one group mean differs"], ["Sample size", n],
        ["F statistic", f], ["Between-group df", df1], ["Within-group df", df2],
        ["P-value", p], ["Significance level", alpha], ["Eta squared", between / (between + within)],
        ["Group confidence level", 1 - alpha],
      ], "Independent observations, approximately normal errors within each group, and equal group variances.",
      "Group intervals use the pooled residual variance and are unadjusted for multiple comparisons. The omnibus test does not identify pairs that differ.",
      inference(p, alpha), { tables: [{ title: "Group means and confidence intervals", result: table([second, "Count", "Mean", "Confidence lower", "Confidence upper"],
        summarized.map(g => [g.label, g.n, g.mean, g.mean - critical * sd / Math.sqrt(g.n), g.mean + critical * sd / Math.sqrt(g.n)])) }] });
    }
    if (levels.length !== 2) throw Error("Select exactly two group levels by filtering the dataset, or use ANOVA.");
    const [a, b] = summarized;
    const pooled = (a.m2 + b.m2) / (n - 2);
    const av = a.variance / a.n;
    const bv = b.variance / b.n;
    const welch = method === "welch";
    const se = Math.sqrt(welch ? av + bv : pooled * (1 / a.n + 1 / b.n));
    const df = welch ? (av + bv) ** 2 / (av ** 2 / (a.n - 1) + bv ** 2 / (b.n - 1)) : n - 2;
    const effect = (a.mean - b.mean) / Math.sqrt(welch ? (a.variance + b.variance) / 2 : pooled);
    return tTest(a.mean - b.mean - reference, se, df, effect, welch ? "Standardized difference (average SD variance)" : "Cohen’s d (pooled SD)", n,
      "Mean difference = " + reference, "Mean difference " + contrast + " " + reference,
      "Observations are independent across and within groups. Outcomes are approximately normal in each group. " +
        (welch ? "Equal variances are unnecessary." : "The population variances are equal."),
      [["Outcome", field], ["Group variable", second], ["First group", a.label], ["First group count", a.n], ["Second group", b.label], ["Second group count", b.n]], settings);
  }

  if (method === "oneSample" || method === "paired") {
    const isPaired = method === "paired";
    if (isPaired && field === second) throw Error("Choose distinct variables measured on the same record.");
    const values = isPaired ? paired(first, index(second)).map(([a, b]) => a - b) : complete;
    if (values.length < 2) throw Error("At least two complete observations are needed.");
    const stats = summary(values), d = Math.sqrt(stats.variance);
    return tTest(stats.mean - reference, d / Math.sqrt(stats.n), stats.n - 1, (stats.mean - reference) / d, isPaired ? "Cohen’s dz" : "Cohen’s d", stats.n,
      "Mean " + (isPaired ? "paired difference" : "value") + " = " + reference,
      "Mean " + (isPaired ? "paired difference" : "value") + " " + contrast + " " + reference,
      isPaired ? "Each row correctly pairs the two measurements. Pairs are independent, and their differences are approximately normal."
        : "Observations are independent and approximately normal, especially in small samples.",
      [["Variables", isPaired ? field + " minus " + second : field]], settings);
  }

  if (method === "jarqueBera" || method === "andersonDarling") {
    if (complete.length < 8) throw Error("Normality tests require at least eight complete observations.");
    // Anderson–Darling re-estimates distribution parameters in each Monte Carlo draw.
    if (method === "andersonDarling" && complete.length > 4000) throw Error("Anderson–Darling simulation supports up to 4,000 complete values. Apply a narrower filter.");
    const n = complete.length;
    const test = normality(complete, method);
    const { p, label } = normalPValue(n, test.statistic, method);
    return outcome(n, [["Variable", field], ["Sample size", n], ["Null hypothesis", "The population follows a normal distribution"],
      ["Alternative hypothesis", "The population departs from normality"],
      [method === "jarqueBera" ? "Jarque–Bera statistic" : "Anderson–Darling A²", test.statistic],
      ["P-value", p], ["Significance level", alpha],
      ...(test.skew === undefined ? [] : [["Skewness", test.skew], ["Excess kurtosis", test.excess ?? null]] as Metric[]),
    ], "Independent observations from a continuous population. The reference normal distribution has fitted location and scale.",
    label + " The test can miss departures in small samples or detect very small departures in large samples.", inference(p, alpha));
  }

  if (method === "zScores") {
    if (complete.length < 2) throw Error("At least two complete observations are needed.");
    const stats = summary(complete);
    const sd = Math.sqrt(stats.m2 / (stats.n - Number(!population)));
    if (sd === 0) throw Error("Z-scores are undefined for a constant field.");
    const values = complete.map(v => ({ value: v, z: (v - stats.mean) / sd })).sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
    return outcome(stats.n, [["Variable", field], ["Sample size", stats.n], ["Mean", stats.mean],
      [population ? "Population SD" : "Sample SD", sd], ["Observations with |z| ≥ 3", values.filter(v => Math.abs(v.z) >= 3).length]],
    "Center and scale are computed on complete observations.", "A high absolute z-score flags an observation for inspection. Skewed distributions and extreme values can distort the mean and SD.",
    "Scores report the signed distance from the selected field’s mean in standard deviations.",
    { tables: [{ title: "Highest absolute z-scores (up to 100 records)", result: table([field, "Z-score"], values.slice(0, 100).map(v => [v.value, v.z])) }] });
  }
  throw Error("Choose a supported statistical method.");
}
