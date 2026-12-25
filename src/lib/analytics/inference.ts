import jstat from "jstat";

export type Group = { name: string; n: number; mean: number; variance: number };
const ALLOWED_TESTS = new Set(["One-sample t", "One-sample Z", "Welch A/B", "ANOVA"]);
const clampP = (p: number) => Math.max(0, Math.min(1, p));
export function compare(groups: Group[], test: string, reference = 0, sigma = 0) {
  if (!ALLOWED_TESTS.has(test)) throw new Error("Unsupported statistical test.");
  if (
    !groups.length ||
    groups.length > 100 ||
    groups.some((g) => !Number.isSafeInteger(g.n) || g.n < 2 || !Number.isFinite(g.mean) || !Number.isFinite(g.variance) || g.variance < 0)
  ) {
    throw new Error("Use 1–100 groups with at least two finite observations each.");
  }
  if (!Number.isFinite(reference)) throw new Error("Choose a finite reference value.");
  if (test.startsWith("One-sample") && groups.length !== 1) throw new Error("Choose one sample.");
  const first = groups[0];
  const n = groups.reduce((sum, g) => sum + g.n, 0);
  if (test === "ANOVA") {
    if (groups.length < 2) throw new Error("Choose two or more groups.");
    const mean = groups.reduce((sum, g) => sum + g.mean * g.n, 0) / n;
    const between = groups.reduce((sum, g) => sum + g.n * (g.mean - mean) ** 2, 0);
    const within = groups.reduce((sum, g) => sum + (g.n - 1) * g.variance, 0);
    if (!within) throw new Error("No within-group variation.");
    const df1 = groups.length - 1;
    const df2 = n - groups.length;
    const F = between / df1 / (within / df2);
    return {
      n,
      df1,
      df2,
      F,
      p: clampP(1 - jstat.centralF.cdf(F, df1, df2)),
      etaSquared: between / (between + within),
    };
  }
  if (test === "Welch A/B" && groups.length !== 2)
    throw new Error("Select a grouping field with exactly two groups.");
  const second = groups[1];
  const z = test === "One-sample Z";
  if (z && (!Number.isFinite(sigma) || !(sigma > 0))) throw new Error("Provide a known positive population standard deviation.");
  const a = (z ? sigma * sigma : first.variance) / first.n;
  const b = second ? second.variance / second.n : 0;
  const se = Math.sqrt(a + b);
  if (!se) throw new Error("The standard error must be positive.");
  let df: number;
  if (second) {
    const scale = Math.max(a, b);
    const sa = a / scale;
    const sb = b / scale;
    df = (sa + sb) ** 2 / ((sa * sa) / (first.n - 1) + (sb * sb) / (second.n - 1));
  } else {
    df = first.n - 1;
  }
  const estimate = first.mean - (second?.mean ?? 0);
  const statistic = (estimate - reference) / se;
  const critical = z ? 1.959963984540054 : jstat.studentt.inv(0.975, df);
  const p = clampP(
    2 * (z ? jstat.normal.cdf(-Math.abs(statistic), 0, 1) : jstat.studentt.cdf(-Math.abs(statistic), df)),
  );
  return {
    n,
    estimate,
    reference,
    se,
    ...(z ? { z: statistic } : { df, t: statistic }),
    p,
    lower95: estimate - critical * se,
    upper95: estimate + critical * se,
  };
}

export function independence(rows: string[][]) {
  const left = new Map<string, number>(),
    right = new Map<string, number>();
  const cells = new Map<string, number>();
  let n = 0;
  for (const [x, y, value] of rows) {
    const count = Number(value);
    if (!Number.isSafeInteger(count) || count <= 0) throw new Error("Use positive whole cell counts.");
    left.set(x, (left.get(x) ?? 0) + count);
    right.set(y, (right.get(y) ?? 0) + count);
    const key = JSON.stringify([x, y]);
    cells.set(key, (cells.get(key) ?? 0) + count);
    n += count;
  }
  if (left.size < 2 || right.size < 2 || left.size * right.size > 1000)
    throw new Error("Use two categorical fields with 2 or more levels and up to 1,000 combinations.");
  let chiSquared = 0;
  for (const [x, a] of left)
    for (const [y, b] of right) {
      const expected = (a * b) / n;
      if (expected < 5)
        throw new Error("Expected count below five. Combine sparse categories before testing.");
      const observed = cells.get(JSON.stringify([x, y])) ?? 0;
      chiSquared += (observed - expected) ** 2 / expected;
    }
  const df = (left.size - 1) * (right.size - 1);
  return {
    n,
    chiSquared,
    df,
    p: clampP(1 - jstat.chisquare.cdf(chiSquared, df)),
    cramersV: Math.sqrt(chiSquared / (n * Math.min(left.size - 1, right.size - 1))),
  };
}
