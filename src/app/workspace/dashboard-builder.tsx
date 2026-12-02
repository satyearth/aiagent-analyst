"use client";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useDatasets } from "./datasets";
import { Chart } from "./chart";
import { MapControls, Filters, Choice } from "./analytics";
import { DashboardGrid } from "./dashboard-grid";
import { readBoards, updateBoards, readQueries, type Dataset, type SavedQuery } from "@/lib/data/catalog";
import { PinnedVisualization } from "./pinned-visualization";
import { newWidget, retailBoard, templateBoard, widgetResult, querySchema } from "@/lib/data/boards";
import { type Widget, type Board, type Boards } from "@/lib/data/board-types";
import { compileMeasureExpr, numeric, recommend, type Filter, type Result } from "@/lib/data/analytics";
import { download } from "@/lib/data/download";

export function DashboardBuilder() {
  const { active, save, datasets, select } = useDatasets();
  const [status, setStatus] = useState(""), [error, setError] = useState("");
  async function sample() {
    if (status) return;
    const existing = datasets.find(d => d.retailDemo);
    if (existing) { await select(existing.id); return; }
    setStatus("Opening retail sales…"); setError("");
    try {
      const res = await fetch("/samples/retail-sales.csv"); if (!res.ok) throw new Error("Sample CSV unavailable.");
      const file = new File([await res.blob()], "Sample retail sales.csv");
      const { inspect } = await import("@/lib/data/engine"); const data = await inspect(file);
      const items = [retailBoard(data, false), retailBoard(data, true)];
      await save({ ...data, retailDemo: true, boards: { items, active: items[0].id } }, file);
    } catch (e) { setError(String(e)); } finally { setStatus(""); }
  }
  return <><h1>Dashboard Builder</h1>{active ? <Workspace key={active.id} data={active} sample={sample} /> : <section className="ws-empty ws-placeholder">
    <p><Link href="/workspace/import-data">Import a dataset</Link> or explore the retail sample.</p><button className="ws-primary" disabled={!!status} onClick={sample}>Open sample dashboards</button></section>}
    {status && <p role="status">{status}</p>}{error && <p role="alert">{error}</p>}</>;
}

function Workspace({ data, sample }: { data: Dataset; sample: () => Promise<void> }) {
  const [state, setState] = useState<Boards>(), [queries, setQueries] = useState<SavedQuery[]>([]), [error, setError] = useState("");
  const [name, setName] = useState(""), [view, setView] = useState(false);
  const [template, setTemplate] = useState<"executive" | "distribution" | "correlation">("executive");

  useEffect(() => {
    let live = true;
    Promise.all([readBoards(data.id), readQueries(data.id)])
      .then(([b, q]) => { if (live) { setState(b); setQueries(q.saved); } })
      .catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [data.id]);

  async function persist(change: (s: Boards) => Boards) {
    try { setState(await updateBoards(data.id, change)); setError(""); } catch (e) { setError(String(e)); }
  }

  const board = state?.items.find(b => b.id === state.active);
  function create() {
    const b: Board = { id: crypto.randomUUID(), name: name.trim() || "Dashboard " + ((state?.items.length ?? 0) + 1), widgets: [], filters: [] };
    void persist(s => ({ active: b.id, items: [...s.items, b] })); setName("");
  }
  function addFromTemplate() {
    const b = templateBoard(data, template);
    void persist(s => ({ active: b.id, items: [...s.items, b] }));
  }
  function exportBoard() {
    if (!board) return;
    download(new Blob([JSON.stringify({ dataset: data.name, board }, null, 2)], { type: "application/json" }), `${board.name || "dashboard"}.json`);
  }

  return <div className="ws-controls">{error && <p role="alert">{error}</p>}{!state ? <p>Opening dashboards…</p> : <>
    <fieldset><legend>{data.name}</legend>
      {state.items.length > 0 && <label>Dashboard<select aria-label="Dashboard" value={state.active} onChange={e => { const active = e.target.value; void persist(s => ({ ...s, active })); }}>{state.items.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
      {!view && <>
        <input aria-label="New dashboard name" placeholder="Dashboard name" value={name} onChange={e => setName(e.target.value)} />
        <button onClick={create}>Create dashboard</button>
        <label>Template<select aria-label="Dashboard template" value={template} onChange={e => setTemplate(e.target.value as typeof template)}>
          <option value="executive">Executive Summary</option>
          <option value="distribution">Distribution &amp; Spread</option>
          <option value="correlation">Correlation &amp; Matrix</option>
        </select></label>
        <button onClick={addFromTemplate}>Apply template</button>
        <button onClick={sample}>Open sample dashboards</button>
      </>}
      {board && <>
        <button onClick={() => setView(!view)}>{view ? "Edit dashboard" : "Presentation mode"}</button>
        <button onClick={exportBoard}>Export layout JSON</button>
      </>}
    </fieldset>

    {state.items.length > 1 && (
      <div className="ws-tabs" role="tablist" aria-label="Dashboard pages">
        {state.items.map(b => (
          <button key={b.id} role="tab" className="ws-tab" aria-selected={b.id === state.active}
            onClick={() => void persist(s => ({ ...s, active: b.id }))}>{b.name}</button>
        ))}
      </div>
    )}

    {board ? <Canvas key={board.id} board={board} data={data} saved={queries} view={view} change={fn => persist(s => ({ ...s, items: s.items.map(b => b.id === board.id ? fn(b) : b) }))} /> :
      <section className="ws-empty"><h2>No dashboards for this dataset</h2><p>Create a dashboard or apply a template to add charts from {data.name}.</p></section>}
  </>}</div>;
}

type Change = (fn: (b: Board) => Board) => Promise<void>;

function Canvas({ board, data, saved, view, change }: { board: Board; data: Dataset; saved: SavedQuery[]; view: boolean; change: Change }) {
  const [selected, setSelected] = useState(""), [cross, setCross] = useState<Filter>(), [drilled, setDrilled] = useState("");
  const [mode, setMode] = useState("Cross-filter");
  const [measureName, setMeasureName] = useState(""), [measureExpr, setMeasureExpr] = useState(""), [measureErr, setMeasureErr] = useState("");
  const current = board.widgets.find(w => w.id === selected);

  function add(copy?: Widget) {
    const y = Math.max(0, ...board.widgets.map(w => w.y + w.h));
    const w = copy ? { ...copy, id: crypto.randomUUID(), y } : newWidget(data, y);
    void change(b => ({ ...b, widgets: [...b.widgets, w] })); setSelected(w.id);
  }
  function pick(w: Widget, value: string) {
    if (w.queryId || !["bar", "line", "area", "pie", "donut", "treemap", "box", "heatmap"].includes(w.mapping.kind)) return;
    setCross({ field: w.mapping.dimension, mode: "equals", value });
    setDrilled(mode === "Drill down" && w.drill ? w.id : "");
  }
  function saveMeasure() {
    setMeasureErr("");
    try {
      const label = measureName.trim();
      if (!label) throw new Error("Enter a measure name.");
      compileMeasureExpr(data, measureExpr);
      const next = { id: crypto.randomUUID(), name: label, expression: measureExpr.trim() };
      void change(b => ({ ...b, measures: [...(b.measures ?? []), next] }));
      setMeasureName(""); setMeasureExpr("");
    } catch (e) { setMeasureErr(String(e)); }
  }

  return <>
    <Filters data={data} filters={board.filters} change={filters => void change(b => ({ ...b, filters }))} />
    <fieldset><legend>Chart interaction</legend>
      <Choice label="On chart click" value={mode} options={["Cross-filter", "Drill down"]} onChange={setMode} />
      {cross && <button onClick={() => { setCross(undefined); setDrilled(""); }}>Clear selection · {cross.field} = {cross.value}</button>}
      {!view && <button onClick={() => add()}>Add widget</button>}
    </fieldset>
    <div className={view ? "ws-dashboard-view" : "ws-builder"}>
      <section className="ws-panel ws-canvas">
        <h2>{board.name}</h2>
        {!board.widgets.length && <p>Add a widget to start building this dashboard.</p>}
        <DashboardGrid
          widgets={board.widgets}
          view={view}
          onLayout={positions => void change(b => ({ ...b, widgets: b.widgets.map(w => ({ ...w, ...positions.get(w.id) })) }))}
          render={w => <>
            <header className="ws-widget-title">
              <strong>{w.title || w.mapping.kind + " · " + w.mapping.measure}</strong>
              {!view && <button onClick={() => setSelected(w.id)}>Configure</button>}
            </header>
            {w.visualization?<PinnedVisualization pin={w.visualization} filters={board.filters} cross={cross} pick={(field,value)=>setCross({field,value,mode:"equals"})}/>:
            <Visual data={data} w={w} saved={saved.find(q => q.id === w.queryId)} filters={board.filters} cross={cross} drilled={drilled === w.id} pick={v => pick(w, v)} />}
          </>}
        />
      </section>
      {!view && <aside className="ws-panel ws-inspector">
        <h2>Fields &amp; Measures</h2>
        <div className="ws-field-list" aria-label="Draggable dataset fields">
          {data.columns.map(c => (
            <span key={c.name} className="ws-field-pill" draggable onDragStart={e => e.dataTransfer.setData("text/plain", c.name)}>
              <small>{numeric(c.type) ? "#" : "Aa"}</small> {c.name}
            </span>
          ))}
        </div>
        <details>
          <summary>Custom measures ({board.measures?.length ?? 0})</summary>
          <fieldset>
            <label>Name<input placeholder="Avg price" value={measureName} onChange={e => setMeasureName(e.target.value)} /></label>
            <label>Expression<input placeholder='SUM("Revenue") / NULLIF(SUM("Units"), 0)' value={measureExpr} onChange={e => setMeasureExpr(e.target.value)} /></label>
            <button onClick={saveMeasure}>Add measure</button>
            {measureErr && <p role="alert">{measureErr}</p>}
            {(board.measures ?? []).map(ms => <p key={ms.id}><strong>{ms.name}</strong>: <code>{ms.expression}</code></p>)}
          </fieldset>
        </details>

        <h2>Widget settings</h2>
        {current?.visualization ? <fieldset><legend>Visualization Studio chart</legend>
          <Link href="/workspace/data-visualization">Open Visualization Studio</Link><button onClick={()=>add(current)}>Duplicate widget</button>
          <button onClick={()=>void change(b=>({...b,widgets:b.widgets.filter(w=>w.id!==selected)}))}>Remove widget</button>
        </fieldset> : current ? <Inspector key={current.id} data={data} widget={current} saved={saved} measures={board.measures ?? []}
          apply={widget => change(b => ({ ...b, widgets: b.widgets.map(w => w.id === widget.id ? { ...widget, x: w.x, y: w.y, w: w.w, h: w.h } : w) }))}
          duplicate={() => add(current)} remove={() => void change(b => ({ ...b, widgets: b.widgets.filter(w => w.id !== selected) }))} /> : <p>Select Configure on a widget.</p>}
      </aside>}
    </div>
  </>;
}

function Visual({ data, w, saved, filters, cross, drilled, pick }: { data: Dataset; w: Widget; saved?: SavedQuery; filters: Filter[]; cross?: Filter; drilled: boolean; pick: (v: string) => void }) {
  const [r, setR] = useState<Result>(), [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    widgetResult(data, drilled ? { ...w, mapping: { ...w.mapping, dimension: w.drill } } : w, cross ? [...filters, cross] : filters, saved)
      .then(r => { if (live) { setR(r); setError(""); } })
      .catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [data, w, saved, filters, cross, drilled]);
  return error ? <p role="alert">{error}</p> : r ? <Chart kind={w.mapping.kind} result={r} color={w.color} labels={w.labels} legend={w.legend} onPick={pick} /> : <p>Loading widget…</p>;
}

function Inspector({ data, widget, saved, measures, apply, duplicate, remove }: {
  data: Dataset;
  widget: Widget;
  saved: SavedQuery[];
  measures: NonNullable<Board["measures"]>;
  apply: (w: Widget) => Promise<void>;
  duplicate: () => void;
  remove: () => void;
}) {
  const [draft, setDraft] = useState(widget), [schema, setSchema] = useState(data), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [over, setOver] = useState<"dimension" | "measure" | "">("");

  const sourceSchema = useCallback(async (id: string) => {
    const q = saved.find(q => q.id === id); return q ? querySchema(data, q) : data;
  }, [data, saved]);

  useEffect(() => {
    let live = true;
    sourceSchema(widget.queryId).then(s => { if (live) setSchema(s); }).catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [sourceSchema, widget.queryId]);

  async function source(queryId: string) {
    setBusy(true);
    try { const s = await sourceSchema(queryId); setSchema(s); setDraft(d => ({ ...d, queryId, mapping: recommend(s), drill: "" })); setError(""); }
    catch (e) { setError(String(e)); } finally { setBusy(false); }
  }

  function handleDrop(target: "dimension" | "measure", fieldName: string) {
    setOver("");
    if (schema.columns.some(c => c.name === fieldName)) {
      setDraft(d => ({ ...d, mapping: { ...d.mapping, [target]: fieldName } }));
    }
  }

  return <>
    <fieldset disabled={busy}>
      <label>Widget title<input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
      <label>Source<select aria-label="Widget source" value={draft.queryId} onChange={e => void source(e.target.value)}><option value="">Dataset</option>{saved.map(q => <option key={q.id} value={q.id}>{q.name}</option>)}</select></label>
      <div className="ws-drop-field" data-over={over === "dimension"}
        onDragOver={e => { e.preventDefault(); setOver("dimension"); }} onDragLeave={() => setOver("")}
        onDrop={e => { e.preventDefault(); handleDrop("dimension", e.dataTransfer.getData("text/plain")); }}>
        <small>Drop field for Dimension: <strong>{draft.mapping.dimension}</strong></small>
      </div>
      <div className="ws-drop-field" data-over={over === "measure"}
        onDragOver={e => { e.preventDefault(); setOver("measure"); }} onDragLeave={() => setOver("")}
        onDrop={e => { e.preventDefault(); handleDrop("measure", e.dataTransfer.getData("text/plain")); }}>
        <small>Drop field for Measure: <strong>{draft.mapping.measure}</strong></small>
      </div>
    </fieldset>
    <MapControls disabled={busy} data={schema} m={draft.mapping} change={mapping => setDraft({ ...draft, mapping })} />
    <fieldset>
      <legend>Calculated measure &amp; Appearance</legend>
      {measures.length > 0 && (
        <label>Calculated measure
          <select aria-label="Calculated measure" value={draft.customExpr ?? ""} onChange={e => setDraft({ ...draft, customExpr: e.target.value })}>
            <option value="">Use standard aggregation</option>
            {measures.map(m => <option key={m.id} value={m.expression}>{m.name}</option>)}
          </select>
        </label>
      )}
      <label>Custom expression<input placeholder='e.g. SUM("Revenue") / COUNT(*)' value={draft.customExpr ?? ""} onChange={e => setDraft({ ...draft, customExpr: e.target.value })} /></label>
      <label>Color<input type="color" value={draft.color} onChange={e => setDraft({ ...draft, color: e.target.value })} /></label>
      <label><input type="checkbox" checked={draft.labels} onChange={e => setDraft({ ...draft, labels: e.target.checked })} /> Show labels</label>
      <label><input type="checkbox" checked={draft.legend ?? false} onChange={e => setDraft({ ...draft, legend: e.target.checked })} /> Show legend</label>
      {!draft.queryId && <label>Drill into<select aria-label="Drill into" value={draft.drill} onChange={e => setDraft({ ...draft, drill: e.target.value })}><option value="">None</option>{data.columns.filter(c => c.name !== draft.mapping.dimension).map(c => <option key={c.name}>{c.name}</option>)}</select></label>}
    </fieldset>
    <fieldset>
      <button disabled={busy} onClick={() => void apply(draft)}>Apply settings</button>
      <button onClick={duplicate}>Duplicate widget</button>
      <button onClick={remove}>Delete widget</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </>;
}
