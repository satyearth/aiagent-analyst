"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import { useCallback, useEffect, useState } from "react";
import { useDatasets } from "./datasets";
import { clearAllWorkspaceData, collectGarbage, storageInventory } from "@/lib/data/catalog";
import { saveTheme, useWorkspaceTheme } from "./theme";

async function readDiagnostics() {
  const [inventory, estimate] = await Promise.all([
    storageInventory(),
    navigator.storage?.estimate?.().catch(() => ({})) ?? Promise.resolve({}),
  ]);
  return { inventory, estimate };
}

let pendingNotice = "";

export function Settings() {
  const { confirm } = useWorkspaceDialog();
  const dark = useWorkspaceTheme();
  const { datasets, manage, project } = useDatasets();
  const [estimate, setEstimate] = useState<{ usage?: number; quota?: number }>({});
  const [inventory, setInventory] = useState<Awaited<ReturnType<typeof storageInventory>>>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(() => {
    const msg = pendingNotice;
    pendingNotice = "";
    return msg;
  });
  const [error, setError] = useState("");

  const applyDiagnostics = useCallback((d: Awaited<ReturnType<typeof readDiagnostics>>) => {
    setInventory(d.inventory);
    setEstimate(d.estimate);
  }, []);

  useEffect(() => {
    let live = true;
    readDiagnostics().then(d => { if (live) applyDiagnostics(d); }).catch(() => {});
    return () => { live = false; };
  }, [datasets.length, applyDiagnostics]);

  async function runCleanup() {
    setBusy(true); setError(""); setStatus("");
    try {
      const removed = await collectGarbage();
      applyDiagnostics(await readDiagnostics());
      setStatus(removed ? `Cleaned ${removed} orphaned storage object(s).` : "No orphaned storage objects found.");
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function wipeAllData() {
    if (!(await confirm("This permanently removes all saved files, cleaned versions, and dashboards from this browser.", "Delete all saved data", true))) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const engine = await import("@/lib/data/engine");
      await Promise.all(datasets.map(d => engine.discard(d.id).catch(() => {})));
      const fresh = await clearAllWorkspaceData();
      pendingNotice = "All saved browser data has been cleared.";
      await manage("open", fresh.id);
      applyDiagnostics(await readDiagnostics());
      setStatus("All saved browser data has been cleared.");
    } catch (e) { pendingNotice = ""; setError(String(e)); }
    finally { setBusy(false); }
  }

  return <>
    <header className="ws-page-head">
      <div>
        <h1>Settings</h1>
        <p>Manage appearance and what Cleanlytics stores locally on this device.</p>
      </div>
      <span className="ws-badge ws-badge-ok">100% Local Storage</span>
    </header>
    <div className="ws-panel ws-data">
      <section className="ws-settings-section">
        <div className="ws-bar">
          <div>
            <h2 style={{ border: 0, padding: 0 }}>Appearance</h2>
            <p className="ws-card-sub">Choose a light or dark appearance.</p>
          </div>
          <div className="ws-segmented" role="group" aria-label="Theme">
            <button type="button" aria-pressed={!dark} onClick={() => saveTheme("light")}>Light theme</button>
            <button type="button" aria-pressed={dark} onClick={() => saveTheme("dark")}>Dark theme</button>
          </div>
        </div>
      </section>

      <section className="ws-settings-section">
        <div className="ws-bar">
          <div>
            <h2 style={{ border: 0, padding: 0 }}>Browser storage</h2>
            <p className="ws-card-sub">See how many saved workbooks and spreadsheets are stored in this browser.</p>
          </div>
        </div>
        {inventory && <dl className="ws-statistics">
          <div><dt>Folders</dt><dd>{inventory.projectCount}</dd></div>
          <div><dt>Tables</dt><dd>{inventory.datasetCount}</dd></div>
          <div><dt>Recorded size</dt><dd>{inventory.recordedBytes.toLocaleString()} B</dd></div>
          <div><dt>Total browser storage</dt><dd>{estimate.usage !== undefined ? `${(estimate.usage / (1024 * 1024)).toFixed(2)} MB` : "Unavailable"}</dd></div>
        </dl>}
        <div className="ws-bar ws-settings-actions">
          <button className="ws-tool" disabled={busy || !project} onClick={() => void runCleanup()}>Clean orphaned files ({inventory?.pendingGarbage ?? 0})</button>
        </div>
      </section>

      <section className="ws-settings-section">
        <div className="ws-bar"><h2>Privacy</h2></div>
        <ul>
          <li>All Excel and CSV reading, data cleaning, dashboard calculations, and file exports run strictly inside your browser.</li>
          <li>Your files and dashboards are saved locally in browser storage and never uploaded or sent anywhere.</li>
        </ul>
      </section>

      <section className="ws-settings-section ws-danger-zone">
        <div className="ws-bar">
          <div><h2>Clear saved data</h2><p className="ws-card-sub">Permanently delete all saved spreadsheets, cleaned versions, and dashboards from this browser.</p></div>
          <button className="ws-tool ws-danger" disabled={busy || !project} onClick={() => void wipeAllData()}>Clear saved data</button>
        </div>
      </section>
      {status && <p role="status" data-tone="success">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </>;
}
