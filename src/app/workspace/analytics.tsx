"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { updateBoards, type Dataset } from "@/lib/data/catalog";
import { newWidget } from "@/lib/data/boards";
import { aggregate, aggregates, correlationMatrix, deriveInsights, numeric, recommend, statistics, temporal, type Filter, type Insight, type Mapping, type Result } from "@/lib/data/analytics";
import { useDatasets } from "./datasets";
import { Chart } from "./chart";

export const kinds = ["bar", "line", "area", "pie", "donut", "treemap", "scatter", "histogram", "heatmap", "box", "table", "kpi"];

export function Choice({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return <label>{label}<select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>{options.map(v => <option key={v}>{v}</option>)}</select></label>;
}

export function MapControls({ data, m, change, disabled = false }: { data: Dataset; m: Mapping; disabled?: boolean; change: (m: Mapping) => void }) {
  const cols = data.columns.map(c => c.name);
  return <fieldset disabled={disabled}><legend>Field mapping</legend>{([
    ["Chart", "kind", kinds],
    ["Dimension", "dimension", cols],
    ["Measure", "measure", cols],
    ["Second field", "second", cols],
    ["Aggregation", "aggregation", Array.from(aggregates)],
    ["Sort", "sort", ["descending", "ascending", "dimension"]],
  ] as [string, keyof Mapping, string[]][]).map(([label, key, options]) =>
    <Choice key={key} label={label} value={m[key]} options={options} onChange={v => change({ ...m, [key]: v })} />)}
  </fieldset>;
}

export function Filters({ data, filters, change }: { data: Dataset; filters: Filter[]; change: (v: Filter[]) => void }) {
  const [field, setField] = useState(data.columns[0].name), [value, setValue] = useState("");
  const dates = data.columns.filter(c => temporal(c.type)).map(c => c.name);
  const [date, setDate] = useState(dates[0] ?? "");
  function range(mode: Filter["mode"], value: string) { change([...filters.filter(f => f.mode !== mode), { field: date, mode, value }].filter(f => f.value)); }
  return <fieldset><legend>Filters</legend><Choice label="Filter field" value={field} options={data.columns.map(c => c.name)} onChange={setField} />
    <label>Equals<input value={value} onChange={e => setValue(e.target.value)} /></label>
    <button disabled={!value} onClick={() => change([...filters.filter(f => f.field !== field || f.mode !== "equals"), { field, value, mode: "equals" }])}>Apply filter</button>
    {!!dates.length && <><Choice label="Date field" value={date} options={dates} onChange={v => { setDate(v); change(filters.filter(f => f.mode === "equals")); }} />
      {(["from", "until"] as const).map(mode => <label key={mode}>{mode}<input type="date" value={filters.find(f => f.mode === mode)?.value ?? ""} onChange={e => range(mode, e.target.value)} /></label>)}</>}
    {filters.map((f, i) => <button key={i} onClick={() => change(filters.filter((_, j) => i !== j))}>{f.field} {f.mode} {f.value} ×</button>)}</fieldset>;
}

export function Analytics() {
  const { active } = useDatasets();
  return <><h1>Analytics</h1>{active ? <Explore key={active.id} data={active} /> : <Link className="ws-primary" href="/workspace/import-data">Import a dataset to explore</Link>}</>;
}

function Explore({ data }: { data: Dataset }) {
  const [m, setM] = useState(() => recommend(data)), [filters, setFilters] = useState<Filter[]>([]);
  const [output, setOutput] = useState<{ stats: Result; chart: Result; insights: Insight[]; matrix: Result | null }>();
  const [showMatrix, setShowMatrix] = useState(false);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      setError(""); setOutput(undefined);
      Promise.all([statistics(data, m.measure, m.second, filters), aggregate(data, m, filters), correlationMatrix(data, filters)])
        .then(async ([stats, chart, matrix]) => {
          const insights = await deriveInsights(data, m, stats, chart, filters);
          if (live) setOutput({ stats, chart, insights, matrix });
        })
        .catch(e => { if (live) setError(String(e)); });
    }, 60);
    return () => { live = false; clearTimeout(timer); };
  }, [data, m, filters]);

  async function pinToDashboard() {
    setNotice(""); setError("");
    try {
      await updateBoards(data.id, prev => {
        const items = [...prev.items];
        const idx = items.findIndex(b => b.id === prev.active);
        const board = idx < 0 ? { id: crypto.randomUUID(), name: "Analytics insights", filters: [...filters], widgets: [] } : items[idx];
        const y = Math.max(0, ...board.widgets.map(w => w.y + w.h));
        const widget = { ...newWidget(data, y), title: `${m.measure} (${m.aggregation}) by ${m.dimension}`, mapping: { ...m } };
        items[idx < 0 ? items.length : idx] = { ...board, widgets: [...board.widgets, widget] };
        return { active: board.id, items };
      });
      setNotice("Chart added to Dashboard Builder.");
    } catch (e) { setError(String(e)); }
  }

  const numericCount = data.columns.filter(c => numeric(c.type)).length;

  return <section className="ws-panel ws-data ws-controls">
    <div className="ws-bar">
      <div>
        <h2 style={{ border: 0, padding: 0 }}>{data.name}</h2>
        <p>{data.rowCount.toLocaleString()} rows · {data.columns.length} columns · Recommended {recommend(data).kind} chart</p>
      </div>
      <div className="ws-bar-group">
        <button className="ws-primary" onClick={() => void pinToDashboard()}>Add to dashboard</button>
      </div>
    </div>
    {notice && <p role="status">{notice} <Link href="/workspace/dashboard-builder">Open Dashboard Builder</Link></p>}
    <Filters data={data} filters={filters} change={setFilters} />
    <MapControls data={data} m={m} change={setM} />
    {error ? <p role="alert">{error}</p> : output ? <>
      <Chart kind={m.kind} result={output.chart} />
      {output.insights.length > 0 && <>
        <h2>Automated insights</h2>
        <div className="ws-insights">
          {output.insights.map((ins, idx) => <article key={idx} className="ws-insight">
            <span className={`ws-badge ${ins.tone === "warn" ? "ws-badge-warn" : ins.tone === "ok" ? "ws-badge-ok" : ""}`}>{ins.title}</span>
            <p style={{ marginTop: 6 }}>{ins.detail}</p>
          </article>)}
        </div>
      </>}
      <h2>Descriptive statistics · {m.measure}</h2>
      <dl className="ws-statistics">{output.stats.columns.map((c, i) => <div key={c}><dt>{c.replaceAll("_", " ")}</dt><dd>{output.stats.rows[0][i] ?? "—"}</dd></div>)}</dl>
      <p>Pearson correlation uses {m.second}. Quartiles and outlier fences use finite numeric values.</p>
      {output.matrix && numericCount >= 2 && <details open={showMatrix} onToggle={e => setShowMatrix(e.currentTarget.open)}>
        <summary>Numeric correlation matrix ({numericCount} numeric columns)</summary>
        {showMatrix && <Chart kind="heatmap" result={output.matrix} labels />}
      </details>}
    </> : <p role="status">Aggregating local data…</p>}
    <p><Link href="/workspace/data-preview">Inspect dataset rows</Link></p>
  </section>;
}
