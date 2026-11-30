import { chiSquareTail, criticalValue, fTail, normalAbsTail, tAbsTail } from "./module7-stat-distributions";

const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const mean = (a: number[]) => a.reduce((sum, value) => sum + value / a.length, 0);
const linearCombination = (values: number[], coefficients: number[]) => dot(values, coefficients);

/** Modified Gram-Schmidt with reorthogonalization. The design is already centered and scaled. */
function leastSquares(rows: number[][], response: number[]) {
  const size = rows[0].length;
  const q: number[][] = [];
  const r = Array.from({ length: size }, () => Array<number>(size).fill(0));
  for (let col = 0; col < size; col++) {
    const residual = rows.map(row => row[col]);
    const norm = Math.sqrt(dot(residual, residual));
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < col; j++) {
        const projection = dot(q[j], residual);
        r[j][col] += projection;
        for (let i = 0; i < residual.length; i++) residual[i] -= projection * q[j][i];
      }
    }
    r[col][col] = Math.sqrt(dot(residual, residual));
    if (!(r[col][col] > Math.max(1, norm) * 1e-10)) throw Error("The design matrix is singular or nearly singular. Remove redundant predictors or check for logistic separation.");
    q.push(residual.map(v => v / r[col][col]));
  }
  function solve(b: number[]): number[] {
    const out = [...b];
    for (let i = size - 1; i >= 0; i--) {
      for (let j = i + 1; j < size; j++) out[i] -= r[i][j] * out[j];
      out[i] /= r[i][i];
    }
    return out;
  }
  const inverse = Array.from({ length: size }, (_, j) => solve(Array.from({ length: size }, (_, i) => Number(i === j))));
  return { coefficients: solve(q.map(column => dot(column, response))), inverse };
}

function sigmoid(x: number) {
  return x >= 0 ? 1 / (1 + Math.exp(-x)) : Math.exp(x) / (1 + Math.exp(x));
}

function logLikelihood(y: number[], xs: number[][], b: number[]) {
  return y.reduce((sum, value, i) => {
    const z = dot(xs[i], b);
    const signed = value === 1 ? -z : z;
    return sum - (signed > 0 ? signed + Math.log1p(Math.exp(-signed)) : Math.log1p(Math.exp(signed)));
  }, 0);
}

function logisticDesign(x: number[][], y: number[], beta: number[]) {
  const response: number[] = [];
  const weighted = x.map((row, i) => {
    const eta = dot(row, beta);
    const p = sigmoid(eta);
    const weight = Math.sqrt(p * (1 - p));
    if (!(weight > 1e-8)) throw Error("Logistic regression is unstable. Check for complete or quasi-complete separation.");
    response.push(eta * weight + (y[i] - p) / weight);
    return row.map(v => v * weight);
  });
  return leastSquares(weighted, response);
}

export function fitRegression(y: number[], predictors: number[][], alpha: number, logistic: boolean) {
  const width = predictors[0]?.length ?? 0;
  const size = width + 1;
  if (width < 1 || width > 8 || y.length <= size + 1) throw Error("Choose up to 8 predictors and at least two more complete records than coefficients.");
  const centers = Array.from({ length: width }, (_, col) => mean(predictors.map(row => row[col])));
  const scales = centers.map((center, col) => Math.sqrt(mean(predictors.map(row => (row[col] - center) ** 2))));
  if (scales.some(s => !(s > 0 && Number.isFinite(s)))) throw Error("All predictors must vary and have a calculable numeric scale.");
  const x = predictors.map(row => [1, ...row.map((value, i) => (value - centers[i]) / scales[i])]);
  const average = mean(y);
  let inverse: number[][];
  let coefficients: number[];
  let score: number;
  let pValue: number | null;
  let effect: number;
  let uncertainty: number;
  let fit: number;
  let note = "";
  const df = y.length - size;

  if (logistic) {
    if (y.some(v => v !== 0 && v !== 1)) throw Error("Binary logistic regression requires a 0/1 or Boolean outcome.");
    const successes = y.reduce((sum, v) => sum + v, 0);
    if (Math.min(successes, y.length - successes) < size) throw Error("Too few events or non-events for the selected predictors.");
    const nullLogOdds = Math.log(average / (1 - average));
    let beta = [nullLogOdds, ...scales.map(() => 0)];
    const nullLikelihood = logLikelihood(y, x, beta);
    let likelihood = nullLikelihood;
    let converged = false;
    for (let iteration = 0; iteration < 50; iteration++) {
      const update = logisticDesign(x, y, beta).coefficients;
      let proposed = update;
      let next = logLikelihood(y, x, proposed);
      for (let shrink = 0; shrink < 20 && next < likelihood - 1e-10; shrink++) {
        proposed = proposed.map((v, i) => (v + beta[i]) / 2);
        next = logLikelihood(y, x, proposed);
      }
      if (next < likelihood - 1e-10 || proposed.some(v => !Number.isFinite(v) || Math.abs(v) > 30)) {
        throw Error("Logistic regression did not stabilize. Check for separation or remove redundant predictors.");
      }
      const delta = Math.max(...proposed.map((v, i) => Math.abs(v - beta[i])));
      beta = proposed;
      likelihood = next;
      if (delta < 1e-8) { converged = true; break; }
    }
    if (!converged) throw Error("Logistic regression did not converge within 50 iterations.");
    inverse = logisticDesign(x, y, beta).inverse;
    coefficients = beta;
    score = Math.max(0, 2 * (likelihood - nullLikelihood));
    pValue = chiSquareTail(score, width);
    effect = 1 - likelihood / nullLikelihood;
    uncertainty = 1;
    fit = -2 * likelihood;
    if (Math.min(successes, y.length - successes) < 10 * width) {
      note = "Few events per predictor. Wald intervals and likelihood-ratio inference can be unreliable.";
    }
  } else {
    const total = y.reduce((sum, value) => sum + (value - average) ** 2, 0);
    if (!(total > 0 && Number.isFinite(total))) throw Error("The response is constant or has an unsupported numeric scale.");
    ({ coefficients, inverse } = leastSquares(x, y.map(value => value - average)));
    coefficients[0] += average;
    const residual = y.reduce((sum, value, i) => sum + (value - linearCombination(x[i], coefficients)) ** 2, 0);
    uncertainty = residual / df;
    fit = Math.sqrt(uncertainty);
    effect = 1 - residual / total;
    score = Math.max(0, (total - residual) / width) / uncertainty;
    const perfectFit = residual / total <= 1e-28;
    pValue = perfectFit ? null : fTail(score, width, df);
    if (perfectFit) note = "The fit is exact to numerical precision. Residual variance is zero, so inferential intervals and tests are uninformative.";
  }
  const tail = logistic ? normalAbsTail : (value: number) => tAbsTail(value, df);
  const cutoff = criticalValue(tail, alpha);
  const rows = Array.from({ length: size }, (_, j) => {
    const transform = j === 0 ? [1, ...centers.map((center, i) => -center / scales[i])]
      : Array.from({ length: size }, (_, i) => i === j ? 1 / scales[j - 1] : 0);
    const coefficient = dot(transform, coefficients);
    const se = Math.sqrt(uncertainty * inverse.reduce((sum, col) => sum + dot(transform, col) ** 2, 0));
    const stat = se > 0 && pValue !== null ? coefficient / se : null;
    return { coefficient, se: stat === null ? null : se, stat, p: stat === null ? null : tail(stat),
      lower: stat === null ? null : coefficient - cutoff * se,
      upper: stat === null ? null : coefficient + cutoff * se };
  });
  return { rows, score: pValue === null ? null : score, pValue, effect, fit, df, note };
}
