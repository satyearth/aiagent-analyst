"use client";

import { useEffect, useRef, useState } from "react";
import { numeric, type Filter, type Result } from "@/lib/data/analytics";
import type { Dataset } from "@/lib/data/catalog";
import { categoryType, loadStatRows } from "@/lib/data/module7-stat-query";
import { statMethods, type StatInput, type StatOutput, type StatSettings } from "@/lib/data/module7-stat-types";
import { ResultTable } from "./chart";

function defaultSettings(data: Dataset): StatSettings {
  const fields = data.columns.filter(c => numeric(c.type)).map(c => c.name);
  return { method: fields.length >= 2 ? "correlation" : fields.length ? "oneSample" : "goodness",
    field: fields[0] ?? data.columns.find(c => categoryType(c.type))?.name ?? "",
    second: fields[1] ?? "", matrix: fields.slice(2, 6), predictors: fields.slice(1, 3),
    alpha: 0.05, reference: 0, alternative: "two-sided", population: false, allowSample: false };
}

function calculate(input: StatInput, signal: AbortSignal): Promise<StatOutput> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL("../../lib/data/module7-stat.worker.ts", import.meta.url));
    const cleanup = () => {
      worker.terminate();
      signal.removeEventListener("abort", cancel);
    };
    const cancel = () => { cleanup(); reject(signal.reason); };
    signal.addEventListener("abort", cancel, { once: true });
    worker.onmessage = ({ data }: MessageEvent<{ output?: StatOutput; error?: string }>) => {
      cleanup();
      if (data.output) resolve(data.output);
      else reject(Error(data.error ?? "The statistical calculation failed."));
    };
    worker.onerror = event => {
      event.preventDefault();
      cleanup();
      reject(Error("The statistical worker could not finish. Use fewer rows or predictors and try again."));
    };
    try { worker.postMessage(input); }
    catch (err) { cleanup(); reject(err); }
  });
}

function Scatter({ points }: { points: NonNullable<StatOutput["points"]> }) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = element.current;
    if (!host) return;
    let disposed = false;
    let release = () => {};
    void import("echarts").then(ec => {
      if (disposed) return;
      const chart = ec.init(host, undefined, { renderer: "svg" });
      const draw = () => {
        const text = getComputedStyle(host).getPropertyValue("--text").trim();
        chart.setOption({
          animation: false,
          color: ["#635acb", "#268c83"],
          textStyle: { color: text },
          tooltip: { renderMode: "richText", trigger: "item" },
          legend: { bottom: 0, textStyle: { color: text } },
          grid: { left: 78, right: 26, top: 24, bottom: 76 },
          xAxis: { type: "value", scale: true, name: points.x, nameLocation: "middle", nameGap: 30, axisLabel: { color: text } },
          yAxis: { type: "value", scale: true, name: points.y, nameLocation: "middle", nameGap: 55, axisLabel: { color: text } },
          series: [
            { name: "Observed", type: "scatter", data: points.rows, symbolSize: 6 },
            ...(points.line ? [{ name: "Least-squares trendline", type: "line" as const, data: points.line, showSymbol: false, silent: true }] : []),
          ],
        }, true);
      };
      draw();
      const box = new ResizeObserver(() => chart.resize());
      box.observe(host);
      const theme = new MutationObserver(draw);
      const shell = host.closest(".ws");
      if (shell) theme.observe(shell, { attributes: true, attributeFilter: ["data-dark"] });
      release = () => { theme.disconnect(); box.disconnect(); chart.dispose(); };
    });
    return () => { disposed = true; release(); };
  }, [points]);
  return <div ref={element} className="ws-chart" role="img" aria-label={points.y + " versus " + points.x + " scatter plot"} />;
}

function Matrix({ result, choose }: { result: Result; choose: (a: string, b: string) => void }) {
  const [metric, setMetric] = useState(2);
  const fields = [...new Set(result.rows.map(row => row[0] ?? ""))];
  const pair = (a: string, b: string) => result.rows.find(r => r[0] === a && r[1] === b);
  return <>
    <label>Matrix statistic <select value={metric} onChange={event => setMetric(Number(event.target.value))}>
      <option value={2}>Pearson</option><option value={3}>Spearman</option><option value={4}>Covariance</option>
    </select></label>
    <div className="ws-grid-scroll"><table>
      <thead><tr><th scope="col">Field</th>{fields.map(f => <th key={f} scope="col">{f}</th>)}</tr></thead>
      <tbody>{fields.map(a => <tr key={a}><th scope="row">{a}</th>{fields.map(b => {
        const row = pair(a, b);
        const value = row?.[metric] === undefined || row[metric] === null ? "Undefined" : Number(row[metric]).toPrecision(4);
        const label = value + " · n=" + (row?.[5] ?? "0");
        return <td key={b}>{a === b ? label :
          <button className="ws-tool" type="button" aria-label={a + " and " + b + " · " + label} onClick={() => choose(a, b)}>{label}</button>}</td>;
      })}</tr>)}</tbody>
    </table></div>
  </>;
}

interface Props {
  data: Dataset;
  filters: Filter[];
  onResult: (result: Result) => void;
  settings?: StatSettings;
  onSettingsChange?: (settings: StatSettings) => void;
}

function FieldChecklist({ choices, selected, limit, apply }: {
  choices: string[]; selected: string[]; limit: number; apply: (values: string[]) => void;
}) {
  return choices.map(value => <label key={value}><input type="checkbox" checked={selected.includes(value)}
    disabled={!selected.includes(value) && selected.length >= limit}
    onChange={event => apply(event.target.checked ? [...selected, value] : selected.filter(v => v !== value))} /> {value}</label>);
}

export function StatisticalAnalysis({ data, filters, onResult, settings, onSettingsChange }: Props) {
  const [local, setLocal] = useState(() => defaultSettings(data));
  const config = settings ?? local;
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [last, setLast] = useState<{ key: string; value: StatOutput; matched: number; size: number; sampled: boolean }>();
  const active = useRef<AbortController | null>(null);
  const scope = JSON.stringify([data.id, data.storageKey, filters]);
  const output = last?.key === JSON.stringify([scope, config]) ? last : undefined;
  useEffect(() => () => { active.current?.abort(); }, [scope]);
  function update(next: StatSettings) {
    active.current?.abort();
    setError("");
    setLocal(next);
    onSettingsChange?.(next);
  }
  async function execute(next = config) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setProgress("Reading eligible records in DuckDB…");
    setError("");
    setLast(undefined);
    try {
      const selection = await loadStatRows(data, filters, next, controller.signal);
      controller.signal.throwIfAborted();
      setProgress("Calculating statistics in the local worker…");
      const value = await calculate({ settings: next, columns: selection.columns, rows: selection.rows }, controller.signal);
      controller.signal.throwIfAborted();
      setLast({ key: JSON.stringify([scope, next]), value, matched: selection.matched, size: selection.rows.length, sampled: selection.sampled });
      const appendix = value.tables?.[0]?.result;
      onResult(appendix ? { columns: appendix.columns, rows: appendix.rows } : value.result);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to run the statistical analysis.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setProgress("");
      }
    }
  }
  const numerics = data.columns.filter(c => numeric(c.type)).map(c => c.name);
  const categories = data.columns.filter(c => categoryType(c.type)).map(c => c.name);
  const primary = (method: StatSettings["method"]) => method === "chiSquare" || method === "goodness"
    ? categories : method === "logistic" ? [...numerics, ...data.columns.filter(c => c.type === "BOOLEAN").map(c => c.name)] : numerics;
  const secondary = (method: StatSettings["method"]) => {
    if (["independent", "welch", "anova", "chiSquare"].includes(method)) return categories;
    return ["linear", "correlation", "paired"].includes(method) ? numerics : [];
  };
  const fields = primary(config.method);
  const secondFields = secondary(config.method).filter(value => value !== config.field);
  const hasGroup = ["independent", "welch", "anova"].includes(config.method);
  const isTTest = ["oneSample", "independent", "welch", "paired"].includes(config.method);
  const changeMethod = (method: StatSettings["method"]) => {
    const choices = primary(method);
    const field = choices.includes(config.field) ? config.field : choices[0] ?? "";
    const options = secondary(method).filter(n => n !== field);
    update({ ...config, method, field, second: options.includes(config.second) ? config.second : options[0] ?? "",
      predictors: config.predictors.filter(n => n !== field && numerics.includes(n)).slice(0, 8) });
  };
  function selectField(field: string) {
    const choices = secondary(config.method).filter(value => value !== field);
    update({ ...config, field, second: choices.includes(config.second) ? config.second : choices[0] ?? "",
      predictors: config.predictors.filter(value => value !== field) });
  }
  const multiple = config.method === "multiple" || config.method === "logistic";
  const correlation = config.method === "correlation";
  const matrix = output?.value.tables?.find(t => t.title === "Correlation matrix values");
  return <section className="ws-panel ws-data ws-controls" aria-label="Statistical analysis">
    <h2>Statistical analysis</h2>
    <fieldset disabled={!!progress}>
      <legend>Method and variables</legend>
      <label>Analysis method <select aria-label="Analysis method" value={config.method} onChange={e => changeMethod(e.target.value as StatSettings["method"])}>
        {Object.entries(statMethods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>{multiple || config.method === "linear" ? "Outcome" : "Variable"}
        <select aria-label={multiple || config.method === "linear" ? "Outcome" : "Variable"} value={config.field} onChange={e => selectField(e.target.value)}><option value="">Choose field</option>
          {fields.map(f => <option key={f}>{f}</option>)}
        </select>
      </label>
      {secondary(config.method).length > 0 && <label>{hasGroup ? "Grouping field" : config.method === "linear" ? "Predictor" : "Second variable"}
        <select aria-label={hasGroup ? "Grouping field" : config.method === "linear" ? "Predictor" : "Second variable"} value={config.second} onChange={e => update({ ...config, second: e.target.value })}>
          <option value="">Choose field</option>{secondFields.map(f => <option key={f}>{f}</option>)}
        </select></label>}
      {config.method !== "zScores" && <label>Significance level
        <input type="number" min="0.001" max="0.2" step="0.001" value={config.alpha} onChange={e => update({ ...config, alpha: Number(e.target.value) })} />
      </label>}
      {isTTest && <>
        <label>Reference value <input type="number" step="any" value={config.reference} onChange={e => update({ ...config, reference: Number(e.target.value) })} /></label>
        <label>Alternative hypothesis <select value={config.alternative} onChange={e => update({ ...config, alternative: e.target.value as StatSettings["alternative"] })}>
          <option value="two-sided">Differs from reference</option><option value="less">Less than reference</option><option value="greater">Greater than reference</option>
        </select></label>
      </>}
      {(correlation || config.method === "zScores") && <label>Reference scale <select value={config.population ? "population" : "sample"}
        onChange={e => update({ ...config, population: e.target.value === "population" })}>
        <option value="sample">Sample</option><option value="population">Population</option>
      </select></label>}
      {multiple && <fieldset><legend>Numeric predictors (up to eight)</legend>
        <FieldChecklist choices={numerics.filter(n => n !== config.field)} selected={config.predictors}
          limit={8} apply={predictors => update({ ...config, predictors })} />
      </fieldset>}
      {correlation && <details><summary>Matrix fields</summary><fieldset><legend>Include up to four additional fields</legend>
        <FieldChecklist choices={numerics.filter(n => n !== config.field && n !== config.second)}
          selected={config.matrix.filter(n => n !== config.field && n !== config.second)} limit={4}
          apply={matrix => update({ ...config, matrix })} />
      </fieldset></details>}
      <label><input type="checkbox" checked={config.allowSample} onChange={e => update({ ...config, allowSample: e.target.checked })} />
        Allow reproducible sampling above the row limit</label>
      <button className="ws-primary" type="button" disabled={!config.field} onClick={() => void execute()}>Run statistics</button>
    </fieldset>
    {progress && <div className="ws-bar"><span role="status">{progress}</span><button className="ws-tool" type="button" onClick={() => active.current?.abort()}>Cancel statistics</button></div>}
    {error && <p role="alert">{error}</p>}
    {output && <>
      <p role="status">{output.sampled ? "Reproducible sample of " + output.size.toLocaleString() + " of " + output.matched.toLocaleString() + " eligible rows. " : ""}
        {output.value.samples.toLocaleString()} complete observations for the selected calculation. Undefined statistics appear as null.</p>
      <h3>{statMethods[config.method]} results</h3>
      <p>{output.value.interpretation}</p>
      <ResultTable result={output.value.result} />
      <details open><summary>Assumptions and limitations</summary>
        <p>{output.value.assumptions}</p>
        <p>{output.value.limitations}</p>
        <p>Blank or missing categories, categories over 512 characters and non-finite numbers are excluded.</p>
      </details>
      {output.value.points && <Scatter points={output.value.points} />}
      {matrix && <section aria-label="Interactive correlation matrix"><h3>Correlation matrix</h3>
        <Matrix result={matrix.result} choose={(a, b) => {
          const next = { ...config, field: a, second: b,
            matrix: [...new Set([config.field, config.second, ...config.matrix])].filter(n => n !== a && n !== b).slice(0, 4) };
          update(next);
          void execute(next);
        }} />
      </section>}
      {output.value.tables?.filter(t => t !== matrix).map(t => <details key={t.title} open><summary>{t.title}</summary><ResultTable result={t.result} /></details>)}
    </>}
  </section>;
}
