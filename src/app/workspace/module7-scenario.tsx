"use client";

import { useEffect, useRef, useState } from "react";
import type { Filter, Result } from "@/lib/data/analytics";
import { editDataset, readDataset, type Dataset } from "@/lib/data/catalog";
import { evaluateScenario } from "@/lib/data/module7-scenario";
import { validateScenario, type ScenarioSettings, type ScenarioVariable } from "@/lib/data/module7-scenario-math";
import { Chart, ResultTable } from "./chart";

type SavedScenario = { id: string; settings: ScenarioSettings };
type ScenarioRecord = Dataset & { module7Scenarios?: SavedScenario[] };
type Props = { data: Dataset; filters: Filter[]; onResult: (result: Result) => void };

function newVariable(id: string, name: string): ScenarioVariable {
  return { id, name, min: -100, max: 100, base: 0, worst: -10, best: 10 };
}
function newScenario(): ScenarioSettings {
  return { name: "", formula: "input", variables: [newVariable("initial", "input")], selected: "initial", target: 0 };
}
const show = (value: number | null) => value === null ? null : String(value);

export function WhatIfAnalysis(props: Props) {
  return <ScenarioPanel key={props.data.id + ":" + (props.data.storageKey ?? "")} {...props} />;
}

function ScenarioPanel({ data, onResult }: Props) {
  const [settings, setSettings] = useState<ScenarioSettings>(newScenario);
  const [saved, setSaved] = useState<SavedScenario[]>([]);
  const [opened, setOpened] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [interactive, setInteractive] = useState(false);
  const [output, setOutput] = useState<Awaited<ReturnType<typeof evaluateScenario>>>();
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    let live = true;
    void readDataset(data.id).then((record: ScenarioRecord | undefined) => {
      if (live) setSaved(record?.module7Scenarios ?? []);
    }).catch(() => { if (live) setError("Could not load saved scenarios."); });
    return () => { live = false; controller.current?.abort(); };
  }, [data.id]);

  function change(next: Partial<ScenarioSettings>) {
    setSettings(current => ({ ...current, ...next }));
    setOutput(undefined); setError(""); setNotice("");
    onResult({ columns: [], rows: [] });
  }

  function editVariable(id: string, patch: Partial<ScenarioVariable>) {
    change({ variables: settings.variables.map(item => item.id === id ? { ...item, ...patch } : item) });
  }

  function removeVariable(id: string) {
    const variables = settings.variables.filter(item => item.id !== id);
    change({ variables, selected: settings.selected === id ? variables[0].id : settings.selected });
  }

  function addVariable() {
    let index = settings.variables.length + 1;
    while (settings.variables.some(variable => variable.name === "input" + index)) index++;
    change({ variables: [...settings.variables, newVariable(crypto.randomUUID(), "input" + index)] });
  }

  async function run() {
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    setBusy(true); setOutput(undefined); setError(""); setNotice("");
    onResult({ columns: [], rows: [] });
    try {
      const result = await evaluateScenario(data, settings, current.signal);
      const selected = settings.variables.find(item => item.id === settings.selected)!;
      const difference = (value: number | null) => value === null ? null : show(value - settings.target);
      const summary = ["Worst", "Base", "Best"].map((label, i) =>
        ["Scenario", label, null, show(result.scenarios[i]), difference(result.scenarios[i])]);
      summary.push(
        ["Goal seek", selected.name, show(result.goal?.input ?? null), show(result.goal?.output ?? null), difference(result.goal?.output ?? null)],
        ["Break-even", selected.name, show(result.breakEven?.input ?? null), show(result.breakEven?.output ?? null), null],
      );
      onResult({
        columns: ["Analysis", "Scenario or assumption", "Input", "Output", "Difference from goal"],
        rows: [...summary, ...result.points.map(point => ["Sensitivity", selected.name, show(point.input), show(point.output), difference(point.output)])],
      });
      setOutput(result);
      setInteractive(true);
    } catch (cause) {
      if (current.signal.aborted) setNotice("Scenario analysis cancelled.");
      else setError(cause instanceof Error ? cause.message : "Scenario calculation failed.");
    } finally {
      setBusy(false);
      controller.current = null;
    }
  }

  async function save() {
    try {
      validateScenario(settings);
      const name = settings.name.trim();
      if (!name) throw new Error("Name this scenario before saving it.");
      const item = { id: opened || crypto.randomUUID(), settings: { ...settings, name } };
      const updated: ScenarioRecord = await editDataset(data.id, (record: ScenarioRecord) => ({
        ...record, module7Scenarios: [item, ...(record.module7Scenarios ?? []).filter(previous => previous.id !== item.id)].slice(0, 40),
      }));
      setSaved(updated.module7Scenarios ?? []);
      setOpened(item.id);
      setNotice("Scenario saved to this dataset.");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the scenario.");
    }
  }

  function reopen(id: string) {
    setOpened(id);
    setInteractive(false);
    change(saved.find(item => item.id === id)?.settings ?? newScenario());
  }

  const selected = settings.variables.find(item => item.id === settings.selected);
  const scenarioTable: Result = {
    columns: ["Scenario", "Calculated output", "Difference from target"],
    rows: ["Worst", "Base", "Best"].map((label, i) => {
      const value = output?.scenarios[i] ?? null;
      return [label, show(value), value === null ? null : show(value - settings.target)];
    }),
  };
  const sensitivity: Result = {
    columns: [selected?.name ?? "Assumption", "Calculated output"],
    rows: output?.points.map(point => [Number(point.input.toPrecision(6)).toString(), show(point.output)]) ?? [],
  };
  const base = output?.scenarios[1] ?? null;
  return <section className="ws-panel ws-controls" aria-labelledby="scenario-heading">
    <h2 id="scenario-heading">What-if analysis</h2>
    <p>Scenario variables are assumptions. Sensitivity, break-even and goal seek vary one input while holding the others at their base values.</p>
    <fieldset disabled={busy}>
      <legend>Scenario formula</legend>
      <label>Saved scenarios<select value={opened} onChange={e => reopen(e.target.value)}>
        <option value="">New scenario</option>{saved.map(item => <option key={item.id} value={item.id}>{item.settings.name}</option>)}
      </select></label>
      <label>Scenario name<input value={settings.name} maxLength={80} onChange={e => setSettings(current => ({ ...current, name: e.target.value }))} /></label>
      <label>Output formula<input value={settings.formula} maxLength={512} onChange={e => change({ formula: e.target.value })} /></label>
      <label>Target output<input type="number" step="any" value={Number.isNaN(settings.target) ? "" : settings.target}
        onChange={e => change({ target: e.target.valueAsNumber })} /></label>
    </fieldset>
    <fieldset disabled={busy}>
      <legend>Assumption variables</legend>
      {settings.variables.map((variable, index) => <fieldset key={variable.id}>
        <legend>Variable {index + 1}</legend>
        <label>Name<input value={variable.name} maxLength={32} onChange={e => editVariable(variable.id, { name: e.target.value })} /></label>
        {(["min", "max", "worst", "base", "best"] as const).map(key => <label key={key}>
          {({ min: "Slider minimum", max: "Slider maximum", worst: "Worst", base: "Base", best: "Best" })[key]}
          <input type="number" step="any" value={Number.isNaN(variable[key]) ? "" : variable[key]} aria-label={key + " " + variable.name}
            onChange={e => editVariable(variable.id, { [key]: e.target.valueAsNumber })} />
        </label>)}
        {Number.isFinite(variable.min) && Number.isFinite(variable.max) && variable.min < variable.max &&
          <label>Adjust base<input type="range" aria-label={"Adjust base " + variable.name} min={variable.min} max={variable.max}
            step="any" value={Number.isFinite(variable.base) ? variable.base : variable.min}
            onChange={e => editVariable(variable.id, { base: e.target.valueAsNumber })}
            onPointerUp={() => { if (interactive) void run(); }}
            onKeyUp={e => { if (interactive && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) void run(); }} />
          </label>}
        <button disabled={settings.variables.length === 1} onClick={() => removeVariable(variable.id)}>Remove {variable.name || "variable"}</button>
      </fieldset>)}
      <button disabled={settings.variables.length === 12} onClick={addVariable}>Add variable</button>
    </fieldset>
    <fieldset disabled={busy}>
      <legend>Compare and solve</legend>
      <label>Sensitivity and goal variable<select value={settings.selected} onChange={e => change({ selected: e.target.value })}>
        {settings.variables.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <button className="ws-primary" onClick={() => void run()}>Evaluate scenarios</button>
      <button onClick={() => void save()}>Save scenario</button>
    </fieldset>
    {busy && <p role="status">Calculating scenarios… <button onClick={() => controller.current?.abort()}>Cancel scenario analysis</button></p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {output && <>
      <ResultTable result={scenarioTable} />
      {output.scenarios.some(value => value === null) && <p>Undefined results may come from division by zero or an incompatible formula result.</p>}
      <p>Goal seek: {output.goal ? selected?.name + " ≈ " + output.goal.input.toPrecision(8) + " produces " + output.goal.output?.toPrecision(8) : "No verified solution within the selected bounds and search resolution."}</p>
      <p>Break-even: {output.breakEven ? selected?.name + " ≈ " + output.breakEven.input.toPrecision(8) + " produces approximately zero." : "No verified zero crossing within the selected bounds and search resolution."}</p>
      {base !== null && <p>{base >= settings.target ? "Base output reaches the target." :
        output.goal ? "Base output falls below the target. Test the goal-seek assumption against operational constraints." :
          "Base output falls below the target. Inspect the sensitivity curve or choose a different assumption."}</p>}
      <Chart result={sensitivity} kind="line" />
      <details><summary>Sensitivity values</summary><ResultTable result={sensitivity} /></details>
      <p>Goal seek searches a bounded grid and refines sign-change intervals. It can miss narrow or touching solutions. A candidate must be verified against the formula.</p>
    </>}
  </section>;
}
