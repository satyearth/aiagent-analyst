import { mean } from "simple-statistics";

export function forecast(values: number[], horizon = 3) {
  if (values.length < 9 || !values.every(Number.isFinite))
    throw new Error("Forecasting needs at least nine consecutive monthly values.");
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 12) throw new Error("Choose 1–12 months.");
  const seasonal = values.length >= 24;
  const models: Record<string, (history: number[], step: number) => number> = {
    "Last month": (history) => history.at(-1)!,
    "Trailing three": (history) => mean(history.slice(-3)),
    "Exponential smoothing (α 0.3)": (history) => history.reduce((level, value) => 0.3 * value + 0.7 * level),
  };
  if (seasonal) models["Last year"] = (history, step) => history[history.length - 12 + step];
  const trials = Math.min(12, Math.floor(values.length / 3));
  const scores = Object.entries(models).map(([name, predict]) => {
    const errors = values.slice(-trials).map((actual, i) => {
      const history = values.slice(0, values.length - trials + i);
      return actual - predict(history, 0);
    });
    return {
      name,
      mae: mean(errors.map(Math.abs)),
      rmse: Math.sqrt(mean(errors.map((e) => e * e))),
      predict,
    };
  });
  const best = [...scores].sort((a, b) => a.mae - b.mae)[0];
  const predictions = Array.from({ length: horizon }, (_, step) => best.predict(values, step));
  if (!predictions.every(Number.isFinite)) throw new Error("Forecast exceeded the supported numeric range.");
  return { scores, best, trials, predictions };
}
