import { useId, useState } from "react";
import { Glyph } from "@/components/ui/glyph";

const MAX_VISIBLE = 200;

export function ModelPicker({
  value,
  models,
  onChange,
}: {
  value: string;
  models: string[];
  onChange: (value: string) => void;
}) {
  const baseId = useId();
  const inputId = `${baseId}-input`;
  const listboxId = `${baseId}-options`;
  const optionId = (i: number) => `${baseId}-opt-${i}`;

  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [active, setActive] = useState(-1);

  const query = filtering ? value.trim().toLowerCase() : "";
  const words = query ? query.split(/\s+/).filter(Boolean) : [];
  const allMatches = words.length
    ? models
        .filter((id) => {
          const lower = id.toLowerCase();
          return words.every((word) => lower.includes(word));
        })
        .sort((a, b) => {
          const al = a.toLowerCase();
          const bl = b.toLowerCase();
          const rank = (s: string) => (s === query ? 0 : s.startsWith(query) ? 1 : 2);
          return rank(al) - rank(bl);
        })
    : models;
  const matches = allMatches.slice(0, MAX_VISIBLE);
  const truncated = allMatches.length > MAX_VISIBLE;
  const noMatches = open && filtering && models.length > 0 && words.length > 0 && allMatches.length === 0;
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
      <label htmlFor={inputId}>Model ID</label>
      <div className="model-picker-control">
        <input
          id={inputId}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? listboxId : undefined}
          aria-activedescendant={highlighted ? optionId(active) : undefined}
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
              document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
            } else if (e.key === "Enter" && highlighted && !e.nativeEvent.isComposing) {
              e.preventDefault();
              select(matches[active]);
            }
          }}
        />
        <span className="model-picker-chevron" aria-hidden="true">
          <Glyph name="chevron" />
        </span>
      </div>
      {expanded && (
        <div className="model-picker-menu">
          {truncated && (
            <div className="model-picker-note" aria-live="polite">
              Showing {MAX_VISIBLE} of {allMatches.length} matching models. Type to narrow.
            </div>
          )}
          <ul id={listboxId} role="listbox" aria-label="Available models">
            {matches.map((id, i) => (
              <li
                key={id}
                id={optionId(i)}
                role="option"
                aria-selected={highlighted ? i === active : id === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(id)}
              >
                {id}
              </li>
            ))}
          </ul>
        </div>
      )}
      {noMatches && (
        <div className="model-picker-empty" role="status">
          No matching models — Save will use this custom ID
        </div>
      )}
    </div>
  );
}
