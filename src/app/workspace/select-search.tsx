"use client";

import { useId, useRef, useState } from "react";
import { Glyph } from "./glyph";

type Choice = { id: string; label: string };

export function SelectSearch({ label, choices, value, change }: { label: string; choices: Choice[]; value?: string; change: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const titleId = useId();
  const shown = choices.filter(choice => choice.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  function open() {
    setQuery("");
    dialog.current?.showModal();
    input.current?.focus();
  }

  function pick(choice: Choice) {
    if (choice.id !== value) change(choice.id);
    dialog.current?.close();
  }

  return <>
    <button type="button" className="ws-select-search-trigger" aria-label={`Search ${label}`} title={`Search ${label}`} aria-haspopup="dialog" onClick={open}><Glyph name="search" /></button>
    <dialog ref={dialog} className="ws-confirm ws-select-search" aria-labelledby={titleId} onClick={event => {
      if (event.target === event.currentTarget) {
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) event.currentTarget.close();
      }
    }}>
      <div className="ws-confirm-head">
        <h2 id={titleId}>Search {label}</h2>
        <button type="button" className="ws-confirm-x" aria-label="Close search" onClick={() => dialog.current?.close()}><Glyph name="close" /></button>
      </div>
      <div className="ws-confirm-body">
        <input ref={input} type="search" aria-label={`Filter ${label}`} value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
          if (event.key === "ArrowDown") { event.preventDefault(); dialog.current?.querySelector<HTMLButtonElement>(".ws-select-choices button:enabled")?.focus(); }
          if (event.key === "Enter") { const first = shown[0]; if (first) pick(first); }
        }} />
        {shown.length ? <ul className="ws-select-choices" aria-label="Matching options" onKeyDown={event => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
          const next = buttons.indexOf(document.activeElement as HTMLButtonElement) + (event.key === "ArrowDown" ? 1 : -1);
          event.preventDefault();
          if (next < 0) input.current?.focus();
          else buttons[next]?.focus();
        }}>
          {shown.map(choice => <li key={choice.id}><button type="button" data-selected={choice.id === value} title={choice.label} onClick={() => pick(choice)}>
            <span>{choice.label}</span>{choice.id === value && <><Glyph name="check" /><span className="sr-only"> (selected)</span></>}
          </button></li>)}
        </ul> : <p role="status">No options match your search.</p>}
      </div>
    </dialog>
  </>;
}
