import { useState } from "react";

export function ModelPicker({
  value,
  models,
  onChange,
}: {
  value: string;
  models: string[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [active, setActive] = useState(-1);
  const words = filtering ? value.toLowerCase().split(/\s+/).filter(Boolean) : [];
  const matches = models.filter((id) => words.every((word) => id.toLowerCase().includes(word))).slice(0, 200);
  const expanded = open && matches.length > 0;
  const highlighted = expanded && active >= 0 && active < matches.length;

  function show() {
    setOpen(true);
    setFiltering(false);
    setActive(-1);
  }
  function select(id: string) {
    onChange(id);
    setOpen(false);
  }

  return (
    <div className="model-picker">
      <label htmlFor="model-id">Model ID</label>
      <input
        id="model-id"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? "model-options" : undefined}
        aria-activedescendant={highlighted ? "model-option-" + active : undefined}
        maxLength={200}
        autoComplete="off"
        spellCheck={false}
        placeholder={models.length ? "Search or enter a model ID" : "Refresh models or enter an ID"}
        value={value}
        onFocus={show}
        onClick={() => !open && show()}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setFiltering(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!expanded) return show();
            const step = e.key === "ArrowDown" ? 1 : -1;
            const next = Math.max(0, Math.min(matches.length - 1, active + step));
            setActive(next);
            document.getElementById("model-option-" + next)?.scrollIntoView({ block: "nearest" });
          } else if (e.key === "Enter" && highlighted && !e.nativeEvent.isComposing) {
            e.preventDefault();
            select(matches[active]);
          }
        }}
      />
      {expanded && (
        <ul id="model-options" role="listbox" aria-label="Available models">
          {matches.map((id, i) => (
            <li
              key={id}
              id={"model-option-" + i}
              role="option"
              aria-selected={highlighted ? i === active : id === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(id)}
            >
              {id}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
