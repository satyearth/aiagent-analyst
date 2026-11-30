/** Lanczos log-gamma approximation. Distribution functions below evaluate the tail directly. */
function logGamma(x: number): number {
  const weights = [
    676.5203681218851, -1259.1392167224028, 771.3234287776531,
    -176.6150291621406, 12.507343278686905, -0.13857109526572012,
    9.984369578019572e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  x -= 1;
  const coefficients = weights.reduce((s, w, i) => s + w / (x + i + 1), 0.9999999999998099);
  const t = x + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(coefficients);
}

const tolerance = 1e-13;
const tiny = 1e-290;
const nonzero = (x: number) => Math.abs(x) >= tiny ? x : x < 0 ? -tiny : tiny;
const probability = (n: number) => Math.min(1, Math.max(0, n));

function betaFraction(a: number, b: number, x: number): number {
  let c = 1;
  let d = 1 / nonzero(1 - (a + b) * x / (a + 1));
  let h = d;
  for (let m = 1; m <= 1000; m++) {
    const even = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 / nonzero(1 + even * d);
    c = nonzero(1 + even / c);
    h *= c * d;
    const odd = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / nonzero(1 + odd * d);
    c = nonzero(1 + odd / c);
    h *= c * d;
    if (Math.abs(c * d - 1) < tolerance) return h;
  }
  throw Error("The beta distribution did not converge.");
}

function regularBeta(x: number, a: number, b: number): number {
  if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  const direct = x < (a + 1) / (a + b + 2);
  return probability(direct ? front * betaFraction(a, b, x) / a : 1 - front * betaFraction(b, a, 1 - x) / b);
}

function gammaTail(a: number, x: number): number {
  if (x === Infinity) return 0;
  if (x <= 0) return 1;
  const front = Math.exp(a * Math.log(x) - x - logGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let i = 1; i <= 1000; i++) {
      term *= x / (a + i);
      sum += term;
      if (Math.abs(term) < tolerance * Math.abs(sum)) return probability(1 - front * sum);
    }
  } else {
    let b = x + 1 - a;
    let c = 1 / tiny;
    let d = 1 / b;
    let h = d;
    for (let i = 1; i <= 1000; i++) {
      const weight = i * (a - i);
      b += 2;
      d = 1 / nonzero(weight * d + b);
      c = nonzero(b + weight / c);
      h *= d * c;
      if (Math.abs(d * c - 1) < tolerance) return probability(front * h);
    }
  }
  throw Error("The chi-square distribution did not converge.");
}

export const chiSquareTail = (x: number, df: number) => gammaTail(df / 2, x / 2);
export const normalAbsTail = (x: number) => gammaTail(0.5, x * x / 2);
export const tAbsTail = (x: number, df: number) => regularBeta(df / (df + x * x), df / 2, 0.5);
export const fTail = (x: number, df1: number, df2: number) => regularBeta(df2 / (df2 + df1 * x), df2 / 2, df1 / 2);

export function criticalValue(tail: (x: number) => number, alpha: number): number {
  let low = 0;
  let high = 1;
  while (tail(high) > alpha) {
    high *= 2;
    if (!Number.isFinite(high)) throw Error("Cannot calculate a finite critical value.");
  }
  for (let i = 0; i < 64; i++) {
    const mid = (low + high) / 2;
    if (tail(mid) > alpha) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}
