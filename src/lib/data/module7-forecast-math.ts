export const forecastMethods = ["Linear trend", "Moving average", "Exponential smoothing", "Seasonal naive"] as const;
export type ForecastMethod = typeof forecastMethods[number];
export const forecastPeriods = ["day", "week", "month", "quarter", "year"] as const;
export type ForecastPeriod = typeof forecastPeriods[number];
export interface ForecastOptions {
  method: ForecastMethod;
  horizon: number;
  holdout: number;
  window: number;
  alpha: number;
  season: number;
}
interface Fit {
  predict: (steps: number) => number[];
  interval?: (steps: number) => number[] | undefined;
}
export interface ForecastAccuracy {
  method: ForecastMethod;
  mae: number;
  rmse: number;
  mape: number | null;
  percentageCount: number;
}
export const defaultForecastOptions: ForecastOptions = {
  method: "Linear trend", horizon: 6, holdout: 20, window: 3, alpha: 0.3, season: 12,
};

const average = (items: number[]) => items.reduce((total, value) => total + value, 0) / items.length;
const periods = (count: number) => Array.from({ length: count }, (_, index) => index);

function fitForecast(values: number[], method: ForecastMethod, options: ForecastOptions): Fit {
  const length = values.length;
  if (length < 3) throw new Error("At least three training periods are required.");
  switch (method) {
    case "Linear trend": {
      const center = (length - 1) / 2;
      const level = average(values);
      const squares = length * (length ** 2 - 1) / 12;
      const slope = values.reduce((sum, value, i) => sum + (i - center) * (value - level), 0) / squares;
      const predict = (steps: number) => periods(steps).map(i => level + slope * (length + i - center));
      const variance = values.reduce((sum, value, i) => sum + (value - level - slope * (i - center)) ** 2, 0) / (length - 2);
      // With at least 30 residual degrees of freedom a normal critical value is a useful approximation.
      const interval = (steps: number) => length < 32 ? undefined :
        periods(steps).map(i => 1.959964 * Math.sqrt(variance * (1 + 1 / length + (length + i - center) ** 2 / squares)));
      return { predict, interval };
    }
    case "Moving average": {
      if (length < options.window) throw new Error("The moving average window exceeds the training history.");
      return { predict: steps => {
        const recent = values.slice(-options.window);
        return periods(steps).map(() => {
          const next = average(recent);
          recent.shift();
          recent.push(next);
          return next;
        });
      } };
    }
    case "Exponential smoothing": {
      const level = values.slice(1).reduce((smoothed, value) =>
        options.alpha * value + (1 - options.alpha) * smoothed, values[0]);
      return { predict: steps => periods(steps).map(() => level) };
    }
    case "Seasonal naive": {
      if (length < 2 * options.season) throw new Error("Seasonal forecasting needs at least two complete cycles in training.");
      return { predict: steps => periods(steps).map(i => values[length - options.season + i % options.season]) };
    }
  }
}

export function forecast(values: number[], options: ForecastOptions) {
  if (values.length < 5 || values.length > 1200 || values.some(value => !Number.isFinite(value))) {
    throw new Error("Use 5–1,200 chronological periods with finite values.");
  }
  if (!forecastMethods.includes(options.method)) throw new Error("Choose a forecast model.");
  if (!Number.isInteger(options.horizon) || options.horizon < 1 || options.horizon > 120) throw new Error("Choose a forecast horizon of 1–120 periods.");
  if (!Number.isFinite(options.holdout) || options.holdout < 10 || options.holdout > 50) throw new Error("Choose a holdout from 10% to 50%.");
  if (!Number.isInteger(options.window) || options.window < 2 || options.window > 120) throw new Error("Choose a moving average window of 2–120 periods.");
  if (!Number.isFinite(options.alpha) || options.alpha <= 0 || options.alpha > 1) throw new Error("Choose a smoothing factor above 0 and at most 1.");
  if (!Number.isInteger(options.season) || options.season < 2 || options.season > 120) throw new Error("Choose a seasonal cycle of 2–120 periods.");

  const holdout = Math.max(2, Math.ceil(values.length * options.holdout / 100));
  const training = values.slice(0, -holdout);
  const observed = values.slice(-holdout);
  if (training.length < 3) throw new Error("The holdout leaves fewer than three periods for training.");

  const comparisons: (ForecastAccuracy | { method: ForecastMethod; error: string })[] = [];
  let validation: number[] = [];
  for (const method of forecastMethods) {
    try {
      // Every model receives exactly the same training values. The entire holdout is predicted in one pass.
      const predicted = fitForecast(training, method, options).predict(holdout);
      const errors = predicted.map((value, i) => Math.abs(value - observed[i]));
      const ratios = errors.flatMap((error, i) => observed[i] === 0 ? [] : [error / Math.abs(observed[i])]);
      const accuracy = { method, mae: average(errors), rmse: Math.sqrt(average(errors.map(e => e ** 2))),
        mape: ratios.length ? 100 * average(ratios) : null, percentageCount: ratios.length };
      if (![accuracy.mae, accuracy.rmse, accuracy.mape ?? 0].every(Number.isFinite)) throw new Error("The model exceeded numeric limits.");
      comparisons.push(accuracy);
      if (method === options.method) validation = predicted;
    } catch (error) {
      comparisons.push({ method, error: (error as Error).message });
    }
  }
  if (!validation.length) {
    const failure = comparisons.find(model => model.method === options.method);
    throw new Error(failure && "error" in failure ? failure.error : "Model fitting failed.");
  }
  const model = fitForecast(values, options.method, options);
  const future = model.predict(options.horizon);
  const bands = model.interval?.(options.horizon);
  if (!future.every(Number.isFinite) || (bands && bands.some(value => !Number.isFinite(value)))) throw new Error("The forecast exceeds numeric limits.");
  return { comparisons, validation, trainingLength: training.length, future, bands };
}

export function nextForecastPeriod(date: string, period: ForecastPeriod) {
  const next = new Date(date + "T00:00:00.000Z");
  if (period === "day" || period === "week") next.setUTCDate(next.getUTCDate() + (period === "week" ? 7 : 1));
  else next.setUTCMonth(next.getUTCMonth() + ({ month: 1, quarter: 3, year: 12 })[period]);
  return next.toISOString().slice(0, 10);
}

export function regularForecastSeries(points: { period: string; value: number | null }[], period: ForecastPeriod, fillZero: boolean) {
  const series: { period: string; value: number }[] = [];
  let filled = 0;
  const append = (date: string, value: number | null) => {
    if (series.length >= 1200) throw new Error("More than 1,200 periods. Shorten the date range or choose a coarser interval.");
    if (value === null) {
      if (!fillZero) throw new Error("Missing period or aggregate. Select zero fill only when missing activity means zero.");
      filled++;
    }
    series.push({ period: date, value: value ?? 0 });
  };
  let next = points[0]?.period;
  for (const point of points) {
    while (next < point.period) {
      append(next, null);
      next = nextForecastPeriod(next, period);
    }
    if (point.period !== next) throw new Error("Forecast periods must be unique and chronological.");
    append(point.period, point.value);
    next = nextForecastPeriod(point.period, period);
  }
  return { series, filled };
}
