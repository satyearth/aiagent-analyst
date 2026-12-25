import { useState } from "react";
import { methods, type Method, type Study } from "@/lib/analytics/research";
import { actions, newTransform, type Transform } from "@/lib/cleaning/pipeline";
import { castTypes } from "@/lib/cleaning/cleaning-options";
import type { Dataset } from "@/lib/storage/catalog";

type Props = {
  data: Dataset;
  siblings: Dataset[];
  onStudy: (study: Study) => void;
  onTransform: (step: Transform) => void;
  close: () => void;
};

export function Tools({ data, siblings, onStudy, onTransform, close }: Props) {
  const [method, setMethod] = useState<Method>("Distribution");
  const [step, setStep] = useState(newTransform(data));
  const [transform, setTransform] = useState(false);
  const { action } = step;
  const other = siblings.find((d) => d.id === step.sources[0]);
  const multiple = action === "Join" || action === "Append";
  const valueLabel: Record<string, string> = {
    Filter: "Condition (for example, amount > 0)",
    Calculate: "Formula (quote column names)",
    "Group by": "Aggregate expression",
    Extract: "Regular expression",
    Split: "Delimiter",
    "Merge text": "Separator",
    Bin: "Bin width",
  };
  const columns = (table: Dataset) =>
    table.columns.map((c) => (
      <option key={c.name} value={c.name}>
        {c.name} · {c.type}
      </option>
    ));
  function update(patch: Partial<Transform>) {
    setStep({ ...step, ...patch });
  }
  return (
    <dialog
      aria-label="Data tools"
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      onCancel={close}
    >
      <div className="chat-row">
        <button aria-pressed={!transform} onClick={() => setTransform(false)}>
          Analyze
        </button>
        <button aria-pressed={transform} onClick={() => setTransform(true)}>
          Transform
        </button>
        <button onClick={close}>Close</button>
      </div>
      {transform ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onTransform(step);
          }}
        >
          <label>
            Operation
            <select
              value={action}
              onChange={(e) => {
                const next = e.target.value as Transform["action"];
                setStep({
                  ...newTransform(data),
                  action: next,
                  value: next === "Cast" ? castTypes[0] : next === "Bin" ? "1" : "",
                });
              }}
            >
              {actions
                .filter((a) => !["Clean", "Reference", "Duplicate table"].includes(a))
                .map((a) => (
                  <option key={a}>{a}</option>
                ))}
            </select>
          </label>
          {!["Filter", "Append", "Transpose", "Calculate"].includes(action) && (
            <label>
              Column
              <select value={step.field} onChange={(e) => update({ field: e.target.value })}>
                {columns(data)}
              </select>
            </label>
          )}
          {action === "Sort" && (
            <label>
              Direction
              <select value={step.value || "Ascending"} onChange={(e) => update({ value: e.target.value })}>
                <option>Ascending</option>
                <option>Descending</option>
              </select>
            </label>
          )}
          {multiple && (
            <label>
              Other attached table
              <select
                required
                value={other?.id ?? ""}
                onChange={(e) => {
                  const chosen = siblings.find((d) => d.id === e.target.value);
                  if (chosen)
                    update({ sources: [chosen.id], second: chosen.columns[0].name, provenance: true });
                }}
              >
                <option value="">Select another table in this project</option>
                {siblings.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {action === "Join" && (
            <label>
              Join type
              <select
                value={step.join}
                onChange={(e) => update({ join: e.target.value as Transform["join"] })}
              >
                {["Inner", "Left", "Right", "Full", "Left anti", "Right anti", "Lookup"].map((j) => (
                  <option key={j}>{j}</option>
                ))}
              </select>
            </label>
          )}
          {[
            "Join",
            "Merge text",
            "Pivot",
            "Fill up",
            "Fill down",
            "Cumulative sum",
            "Percentage change",
          ].includes(action) && (
            <label>
              {action.startsWith("Fill") || action === "Cumulative sum" || action === "Percentage change"
                ? "Order by"
                : action === "Pivot"
                  ? "Sum field"
                  : "Second column"}
              <select value={step.second} onChange={(e) => update({ second: e.target.value })}>
                {columns(other ?? data)}
              </select>
            </label>
          )}
          {[
            "Calculate",
            "Duplicate column",
            "Rename",
            "Split",
            "Merge text",
            "Extract",
            "Group by",
            "Index",
            "Bin",
            "Cumulative sum",
            "Percentage change",
            "Normalize",
            "Standardize",
            "Rank",
            "Month start",
          ].includes(action) && (
            <label>
              Output name
              <input required value={step.name} onChange={(e) => update({ name: e.target.value })} />
            </label>
          )}
          {action === "Cast" && (
            <label>
              Type
              <select value={step.value} onChange={(e) => update({ value: e.target.value })}>
                {castTypes.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
          )}
          {valueLabel[action] && (
            <label>
              {valueLabel[action]}
              <input required value={step.value} onChange={(e) => update({ value: e.target.value })} />
            </label>
          )}
          <button type="submit">Preview changes</button>
        </form>
      ) : (
        <form
          key={method}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const rawRef = form.get("reference");
            const rawSigma = form.get("sigma");
            onStudy({
              method,
              fields: form.getAll("field").map(String),
              ...(rawRef !== null && String(rawRef).trim() !== "" ? { reference: Number(rawRef) } : {}),
              ...(rawSigma !== null && String(rawSigma).trim() !== "" ? { sigma: Number(rawSigma) } : {}),
            });
          }}
        >
          <label>
            Method
            <select value={method} onChange={(e) => setMethod(e.target.value as Method)}>
              {Object.keys(methods).map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          {methods[method].map((label) => (
            <label key={label}>
              {label}
              <select name="field" required defaultValue="">
                <option value="">Choose a field</option>
                {columns(data)}
              </select>
            </label>
          ))}
          {method.startsWith("One-sample") && (
            <label>
              Null mean
              <input type="number" step="any" required name="reference" defaultValue={0} />
            </label>
          )}
          {method === "One-sample Z" && (
            <label>
              Population standard deviation
              <input type="number" step="any" required name="sigma" min="0" />
            </label>
          )}
          <button type="submit">Run locally</button>
        </form>
      )}
    </dialog>
  );
}
