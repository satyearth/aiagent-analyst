import { createRoot } from "react-dom/client";
import { useState } from "react";
import type { UploadTable } from "@/lib/parsing/file-import";
import { ResultTable } from "@/components/ui/chart";

function Intake({ tables, done }: { tables: UploadTable[]; done: (tables: UploadTable[]) => void }) {
  const [selected, setSelected] = useState(() => tables.filter((t) => t.data && t.defaultSelected));
  return (
    <>
      <h2>Review tables</h2>
      {tables.map((item, i) => (
        <section key={i}>
          <label>
            <input
              type="checkbox"
              disabled={!item.data}
              checked={selected.includes(item)}
              onChange={(event) =>
                setSelected(event.target.checked ? [...selected, item] : selected.filter((t) => t !== item))
              }
            />
            {item.data?.name ?? item.title} · {item.data ? item.data.rowCount + " rows" : item.error}
          </label>
          {item.missingCacheCount ? <p>{item.missingCacheCount} formulas have no cached value.</p> : null}
          {item.ambiguous && <p>Check the detected range and header before attaching.</p>}
          {item.preview && (
            <details>
              <summary>Preview {item.range}</summary>
              <ResultTable result={item.preview} />
            </details>
          )}
        </section>
      ))}
      <div className="chat-row chat-review-actions">
        <button type="button" className="ws-tool" onClick={() => done([])}>Cancel</button>
        <button type="button" className="ws-primary" disabled={!selected.length} onClick={() => done(selected)}>
          Attach selected
        </button>
      </div>
    </>
  );
}

export function chooseTables(tables: UploadTable[], signal: AbortSignal): Promise<UploadTable[]> {
  signal.throwIfAborted();
  if (tables.length === 1 && tables[0].data && !tables[0].ambiguous && !tables[0].missingCacheCount)
    return Promise.resolve(tables);
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "intake-review";
    document.querySelector(".chat-shell")!.append(dialog);
    const root = createRoot(dialog);
    const cancel = () => done([]);
    function done(selected: UploadTable[]) {
      signal.removeEventListener("abort", cancel);
      dialog.close();
      root.unmount();
      dialog.remove();
      resolve(selected);
    }
    dialog.oncancel = cancel;
    signal.addEventListener("abort", cancel, { once: true });
    root.render(<Intake tables={tables} done={done} />);
    dialog.showModal();
  });
}
