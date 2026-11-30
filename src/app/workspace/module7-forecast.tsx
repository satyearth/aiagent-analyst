"use client";

import { useEffect, useRef, useState } from "react";
import type { EChartsOption } from "echarts";
import { numeric, temporal, type Filter, type Result } from "@/lib/data/analytics";
import { editDataset, readDataset, type Dataset } from "@/lib/data/catalog";
import { forecastAggregations, readForecastSeries, type ForecastAggregation } from "@/lib/data/module7-forecast";
import {
  defaultForecastOptions, forecastMethods, forecastPeriods, nextForecastPeriod,
  regularForecastSeries, type ForecastOptions, type ForecastPeriod, type forecast,
} from "@/lib/data/module7-forecast-math";
import { ResultTable } from "./chart";

interface ForecastSettings {
  date: string;
  measure: string;
  aggregation: ForecastAggregation;
  period: ForecastPeriod;
  fillZero: boolean;
  trimEdges: boolean;
  options: ForecastOptions;
}
type ForecastOutput = ReturnType<typeof forecast>;
type ForecastRecord = Dataset & { module7Forecast?: ForecastSettings };
type Props = { data: Dataset; filters: Filter[]; onResult: (result: Result) => void };

function runForecast(values: number[], options: ForecastOptions, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<ForecastOutput>((resolve, reject) => {
    const worker = new Worker(new URL("../../lib/data/module7-forecast.worker.ts", import.meta.url));
    const clean = () => {
      worker.terminate();
      signal.removeEventListener("abort", cancel);
    };
    const cancel = () => { clean(); reject(signal.reason); };
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = () => { clean(); reject(new Error("The local forecast worker stopped.")); };
    worker.onmessage = ({ data }: MessageEvent<{ result?: ForecastOutput; error?: string }>) => {
      clean();
      if (!data.result) reject(new Error(data.error ?? "Forecast failed."));
      else resolve(data.result);
    };
    worker.postMessage({ values, options });
  });
}

function ForecastChart({ result }: { result: Result }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let active = true;
    let dispose = () => {};
    void import("echarts").then(echarts => {
      if (!active) return;
      const chart = echarts.init(element, undefined, { renderer: "svg" });
      const values = (col: number) => result.rows.map(row => row[col] === null ? null : Number(row[col]));
      const draw = () => {
        const theme = getComputedStyle(element);
        const ink = theme.getPropertyValue("--text");
        const actual = values(1);
        const future = values(3);
        const first = future.findIndex(value => value !== null);
        if (first > 0) future[first - 1] = actual[first - 1];
        const option: EChartsOption = {
          animation: false,
          legend: { bottom: 0, textStyle: { color: ink } },
          textStyle: { color: ink },
          tooltip: { trigger: "axis", renderMode: "richText" },
          grid: { left: 68, right: 22, bottom: 64, top: 18 },
          xAxis: { type: "category", data: result.rows.map(row => row[0] ?? "") },
          yAxis: { type: "value", scale: true },
          color: ["#625acb", "#398788", "#d58c47"],
          series: [
            { name: "History", type: "line", showSymbol: false, data: actual },
            { name: "Holdout prediction", type: "line", showSymbol: false, data: values(2), lineStyle: { type: "dotted", width: 3 } },
            { name: "Forecast", type: "line", showSymbol: false, data: future, lineStyle: { type: "dashed", width: 3 } },
          ],
        };
        chart.setOption(option);
      };
      const size = new ResizeObserver(() => chart.resize());
      size.observe(element);
      const theme = new MutationObserver(draw);
      const workspace = element.closest(".ws");
      if (workspace) theme.observe(workspace, { attributes: true, attributeFilter: ["data-dark"] });
      draw();
      dispose = () => { size.disconnect(); theme.disconnect(); chart.dispose(); };
    });
    return () => { active = false; dispose(); };
  }, [result]);
  return <div ref={host} className="ws-chart" role="img" aria-label="Observed history, holdout predictions and future forecast" />;
}

function defaults(data: Dataset): ForecastSettings {
  const measure = data.columns.find(column => numeric(column.type))?.name ?? "";
  return { date: data.columns.find(column => temporal(column.type))?.name ?? "", measure,
    aggregation: measure ? "Sum" : "Count", period: "month", fillZero: false, trimEdges: false,
    options: defaultForecastOptions };
}

export function ForecastAnalysis(props: Props) {
  return <ForecastPanel key={props.data.id + ":" + (props.data.storageKey ?? "")} {...props} />;
}

function ForecastPanel({ data, filters, onResult }: Props) {
  const [settings, setSettings] = useState<ForecastSettings>(() => defaults(data));
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [output, setOutput] = useState<{ key: string; result: Result; comparison: Result; note: string }>();
  const work = useRef<AbortController | null>(null);
  const filterKey = JSON.stringify(filters);
  const key = JSON.stringify(settings) + filterKey;
  const result = output?.key === key ? output : undefined;
  const dates = data.columns.filter(column => temporal(column.type));
  const measures = data.columns.filter(column => numeric(column.type));
  const { date, measure, aggregation, options, period, fillZero, trimEdges } = settings;

  useEffect(() => {
    let live = true;
    void readDataset(data.id).then((record: ForecastRecord | undefined) => {
      if (!live) return;
      const saved = record?.module7Forecast;
      if (saved && record) {
        const defaultSettings = defaults(record);
        setSettings({ ...saved,
          date: record.columns.some(column => column.name === saved.date && temporal(column.type)) ? saved.date : defaultSettings.date,
          measure: record.columns.some(column => column.name === saved.measure && numeric(column.type)) ? saved.measure : defaultSettings.measure,
          aggregation: defaultSettings.measure ? saved.aggregation : "Count",
        });
      }
    }).catch(() => {}).finally(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [data.id]);

  useEffect(() => () => work.current?.abort(), [filterKey]);

  function change(next: Partial<ForecastSettings>) {
    setSettings(current => ({ ...current, ...next }));
    setError("");
    setStatus("");
    onResult({ columns: [], rows: [] });
  }
  function setOption<K extends keyof ForecastOptions>(option: K, value: ForecastOptions[K]) {
    change({ options: { ...options, [option]: value } });
  }

  async function run() {
    if (work.current) return;
    const controller = new AbortController();
    work.current = controller;
    setBusy(true); setError(""); setOutput(undefined); setStatus("");
    onResult({ columns: [], rows: [] });
    try {
      const extracted = await readForecastSeries(data, filters, date, measure, aggregation, period, controller.signal);
      const points = extracted.points.slice();
      if (trimEdges && period !== "day" && points.length) {
        if (points[0].firstDay > points[0].period) points.shift();
        const last = points.at(-1);
        if (last && nextForecastPeriod(last.lastDay, "day") < nextForecastPeriod(last.period, period)) points.pop();
      }
      const { series, filled } = regularForecastSeries(points, period, fillZero);
      const fitted = await runForecast(series.map(point => point.value), options, controller.signal);
      controller.signal.throwIfAborted();
      const observedPeriods = new Set(points.filter(point => point.value !== null).map(point => point.period));
      const rows: Result["rows"] = series.map((point, i) => [
        point.period, String(point.value), i < fitted.trainingLength ? null : String(fitted.validation[i - fitted.trainingLength]),
        null, null, null, observedPeriods.has(point.period) ? "Observed" : "Assumed zero",
      ]);
      let next = series.at(-1)!.period;
      for (const [i, value] of fitted.future.entries()) {
        next = nextForecastPeriod(next, period);
        const band = fitted.bands?.[i];
        rows.push([next, null, null, String(value), band === undefined ? null : String(value - band), band === undefined ? null : String(value + band), "Forecast"]);
      }
      const result = { columns: ["Period", "Historical value", "Holdout prediction", "Forecast", "Approx. 95% lower", "Approx. 95% upper", "Data status"], rows };
      const comparison = {
        columns: ["Model", "MAE", "RMSE", "MAPE (%)", "MAPE periods", "Notes"],
        rows: fitted.comparisons.map(item => "error" in item ? [item.method, null, null, null, null, item.error] :
          [item.method, item.mae.toPrecision(6), item.rmse.toPrecision(6), item.mape?.toPrecision(6) ?? null,
            String(item.percentageCount), item.percentageCount === fitted.validation.length ? null : "Zero observations excluded from MAPE"]),
      };
      const note = [
        fitted.trainingLength + " training periods and " + fitted.validation.length + " chronological holdout periods.",
        points.length === extracted.points.length ? "" : "Potentially incomplete edge periods excluded.",
        extracted.missingDates ? "Rows without valid dates were excluded." : "",
        filled ? filled + " missing periods or aggregates were filled with zero by assumption." : "",
      ].filter(Boolean).join(" ");
      setOutput({ key, result, comparison, note });
      onResult(result);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Forecast failed.");
      else setStatus("Forecast cancelled.");
    } finally {
      work.current = null;
      setBusy(false);
    }
  }

  async function save() {
    try {
      await editDataset(data.id, record => ({ ...record, module7Forecast: settings }));
      setStatus("Forecast settings saved to this dataset.");
    } catch {
      setError("Could not save the forecast settings locally.");
    }
  }

  return <section className="ws-panel ws-controls" aria-labelledby="forecast-heading">
    <h2 id="forecast-heading">Forecast</h2>
    {dates.length === 0 ? <p>Choose a dataset with a date or timestamp field to build a forecast.</p> : <>
      <fieldset disabled={!ready || busy}>
        <legend>Historical series</legend>
        <label>Date field<select value={date} onChange={e => change({ date: e.target.value })}>{dates.map(column =>
          <option key={column.name}>{column.name}</option>)}</select></label>
        <label>Period<select value={period} onChange={e => change({ period: e.target.value as ForecastPeriod })}>{forecastPeriods.map(value =>
          <option key={value}>{value}</option>)}</select></label>
        <label>Aggregation<select value={aggregation} onChange={e => change({ aggregation: e.target.value as ForecastAggregation })}>
          {forecastAggregations.filter(value => measures.length || value === "Count").map(value => <option key={value}>{value}</option>)}</select></label>
        {aggregation !== "Count" && <label>Value field<select value={measure} onChange={e => change({ measure: e.target.value })}>
          {measures.map(column => <option key={column.name}>{column.name}</option>)}</select></label>}
        <label><input type="checkbox" checked={fillZero} onChange={e => change({ fillZero: e.target.checked })} /> Treat gaps as zero</label>
        <label><input type="checkbox" checked={trimEdges} onChange={e => change({ trimEdges: e.target.checked })} /> Exclude potentially incomplete edge periods</label>
      </fieldset>
      <fieldset disabled={!ready || busy}>
        <legend>Model settings</legend>
        <label>Forecast method<select value={options.method} onChange={e => setOption("method", e.target.value as ForecastOptions["method"])}>
          {forecastMethods.map(method => <option key={method}>{method}</option>)}</select></label>
        <label>Horizon<input type="number" min="1" max="120" value={options.horizon || ""} onChange={e => setOption("horizon", Number(e.target.value))} /></label>
        <label>Holdout (%)<input type="number" min="10" max="50" value={options.holdout || ""} onChange={e => setOption("holdout", Number(e.target.value))} /></label>
        <label>Average window<input type="number" min="2" max="120" value={options.window || ""} onChange={e => setOption("window", Number(e.target.value))} /></label>
        <label>Smoothing alpha<input type="number" min="0.01" max="1" step="0.01" value={options.alpha || ""} onChange={e => setOption("alpha", Number(e.target.value))} /></label>
        <label>Season length<input type="number" min="2" max="120" value={options.season || ""} onChange={e => setOption("season", Number(e.target.value))} /></label>
        <button className="ws-primary" onClick={() => void run()}>Run forecast</button>
        <button onClick={() => void save()}>Save forecast settings</button>
      </fieldset>
      {busy && <p role="status">Preparing and fitting forecast… <button onClick={() => work.current?.abort()}>Cancel forecast</button></p>}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      {result && <>
        <p>{result.note} Models share one holdout. The selected model is refit on all observed data for future predictions.</p>
        <ForecastChart result={result.result} />
        <details open><summary>Backtest comparison</summary><ResultTable result={result.comparison} /></details>
        <details><summary>Historical and forecast values</summary><ResultTable result={result.result} /></details>
      </>}
      <details><summary>Model assumptions</summary><p>Forecasts extrapolate the selected aggregation and its history. Moving averages forecast recursively. Simple exponential smoothing holds the final level constant. Seasonal naive repeats the most recent complete cycle. Linear trend intervals are approximate and require at least 32 observations and reasonably independent, constant-variance residuals. A single holdout tests one historical cutoff. Future conditions may differ.</p></details>
    </>}
  </section>;
}
