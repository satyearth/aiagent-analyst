import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultForecastOptions, forecast, nextForecastPeriod, regularForecastSeries } from "../src/lib/data/module7-forecast-math.ts";

const values = Array.from({ length: 50 }, (_, i) => 5 + 2 * i);
const options = { ...defaultForecastOptions, horizon: 3, window: 2, season: 4 };

test("linear forecasts exact trend and calculates prediction intervals", () => {
  const result = forecast(values, options);
  assert.deepEqual(result.future, [105, 107, 109]);
  assert.deepEqual(result.bands, [0, 0, 0]);
  assert.equal(result.trainingLength, 40);
  assert.equal(result.comparisons.find(item => item.method === "Linear trend").rmse, 0);
  assert.deepEqual(result.validation, values.slice(-10));
});

test("models use chronological holdout without learning from the held-out values", () => {
  const original = forecast(values, options);
  const changed = forecast([...values.slice(0, -10), ...Array(10).fill(999)], options);
  assert.deepEqual(original.validation, changed.validation);
  assert.notEqual(original.comparisons[0].mae, changed.comparisons[0].mae);
  assert.notDeepEqual(original.future, changed.future);
});

test("moving average, smoothing and seasonal repetition yield known forecasts", () => {
  const moving = forecast([1, 2, 3, 4, 5, 6], { ...options, method: "Moving average" });
  assert.deepEqual(moving.future, [5.5, 5.75, 5.625]);
  const smoothing = forecast([1, 2, 3, 4, 5, 6], { ...options, alpha: 1, method: "Exponential smoothing" });
  assert.deepEqual(smoothing.future, [6, 6, 6]);
  const seasonal = forecast(Array.from({ length: 16 }, (_, i) => [3, 7, 2, 5][i % 4]), { ...options, method: "Seasonal naive" });
  assert.deepEqual(seasonal.future, [3, 7, 2]);
  assert.equal(seasonal.comparisons.find(item => item.method === "Seasonal naive").rmse, 0);
});

test("forecast validation handles zero MAPE denominators and short or invalid series", () => {
  const flat = forecast(Array(20).fill(0), options);
  assert.ok(flat.comparisons.every(item => item.mape === null && item.percentageCount === 0));
  assert.deepEqual(flat.future, [0, 0, 0]);
  assert.equal(flat.bands, undefined);
  assert.throws(() => forecast([1, 2], options), /5–1,200/);
  assert.throws(() => forecast([1, 2, 3, 4, NaN], options), /finite/);
  assert.throws(() => forecast(values, { ...options, alpha: 0 }), /smoothing factor/);
  assert.throws(() => forecast(values.slice(0, 10), { ...options, season: 8, method: "Seasonal naive" }), /complete cycles/);
});

test("irregular date buckets require an explicit missing-period policy", () => {
  const points = [{ period: "2024-02-28", value: 2 }, { period: "2024-03-01", value: 5 }];
  assert.throws(() => regularForecastSeries(points, "day", false), /Missing period/);
  assert.deepEqual(regularForecastSeries(points, "day", true),
    { series: [points[0], { period: "2024-02-29", value: 0 }, points[1]], filled: 1 });
  assert.equal(nextForecastPeriod("2024-12-30", "week"), "2025-01-06");
  assert.equal(nextForecastPeriod("2024-12-01", "month"), "2025-01-01");
  assert.equal(nextForecastPeriod("2024-10-01", "quarter"), "2025-01-01");
  assert.equal(nextForecastPeriod("2024-01-01", "year"), "2025-01-01");
});
