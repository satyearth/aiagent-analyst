"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import { useCallback, useEffect, useState } from "react";
import { useDatasets } from "./datasets";
import { clearAllWorkspaceData, collectGarbage, storageInventory } from "@/lib/data/catalog";
import { saveTheme, saveWorkspaceGuidance, useWorkspaceGuidance, useWorkspaceTheme } from "./theme";

async function listModelCaches() {
  const names: string[] = [];
  if (typeof caches !== "undefined") {
    for (const key of await caches.keys()) {
      if (/webllm|mlc/i.test(key)) names.push(`Cache: ${key}`);
    }
  }
  if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
    for (const db of await indexedDB.databases()) {
      if (db.name && /webllm|mlc/i.test(db.name)) names.push(`IndexedDB: ${db.name}`);
    }
  }
  return names;
}

async function clearModelCaches() {
  if (typeof caches !== "undefined") {
    for (const key of await caches.keys()) {
      if (/webllm|mlc/i.test(key)) await caches.delete(key);
    }
  }
  if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
    for (const db of await indexedDB.databases()) {
      if (db.name && /webllm|mlc/i.test(db.name)) {
        await new Promise<void>(resolve => {
          const req = indexedDB.deleteDatabase(db.name!);
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
        });
      }
    }
  }
}

async function readDiagnostics() {
  const [inventory, estimate, modelCaches] = await Promise.all([
    storageInventory(),
    navigator.storage?.estimate?.().catch(() => ({})) ?? Promise.resolve({}),
    listModelCaches().catch(() => []),
  ]);
  return { inventory, estimate, modelCaches };
}

let pendingNotice = "";

export function Settings() {
  const { confirm } = useWorkspaceDialog();
  const dark = useWorkspaceTheme();
  const guided = useWorkspaceGuidance();
  const { datasets, manage, project } = useDatasets();
  const [estimate, setEstimate] = useState<{ usage?: number; quota?: number }>({});
  const [inventory, setInventory] = useState<Awaited<ReturnType<typeof storageInventory>>>();
  const [gpuInfo, setGpuInfo] = useState("Checking WebGPU support…");
  const [modelCaches, setModelCaches] = useState<string[]>([]);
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
    setModelCaches(d.modelCaches);
  }, []);

  useEffect(() => {
    let live = true;
    readDiagnostics().then(d => { if (live) applyDiagnostics(d); }).catch(() => {});
    if (typeof navigator !== "undefined" && "gpu" in navigator && navigator.gpu) {
      navigator.gpu.requestAdapter()
        .then(adapter => {
          if (!live) return;
          setGpuInfo(adapter
            ? `WebGPU adapter available (max storage buffer: ${Math.round(adapter.limits.maxStorageBufferBindingSize / (1024 * 1024))} MB).`
            : "WebGPU adapter unavailable on this device. Rule-based Smart Assistant fallback is active.");
        })
        .catch(() => { if (live) setGpuInfo("WebGPU unavailable. Rule-based Smart Assistant fallback is active."); });
    } else {
      queueMicrotask(() => { if (live) setGpuInfo("WebGPU API unavailable in this browser. Rule-based Smart Assistant fallback is active."); });
    }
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
    if (!(await confirm("This permanently removes all local projects, datasets, dashboards, reports, and conversation history.", "Delete all local data", true))) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const engine = await import("@/lib/data/engine");
      await Promise.all(datasets.map(d => engine.discard(d.id).catch(() => {})));
      const fresh = await clearAllWorkspaceData();
      pendingNotice = "All local workspace data has been cleared.";
      await manage("open", fresh.id);
      applyDiagnostics(await readDiagnostics());
      setStatus("All local workspace data has been cleared.");
    } catch (e) { pendingNotice = ""; setError(String(e)); }
    finally { setBusy(false); }
  }

  async function wipeModels() {
    if (!(await confirm("Remove locally cached WebLLM model weights from this browser?", "Clear model cache", true))) return;
    setBusy(true); setError(""); setStatus("");
    try {
      await clearModelCaches();
      applyDiagnostics(await readDiagnostics());
      setStatus("Cached AI model storage cleared.");
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  return <>
    <header className="ws-page-head">
      <div>
        <h1>Settings</h1>
        <p>Choose how your workspace looks and manage what it keeps on this device.</p>
      </div>
      <span className="ws-badge ws-badge-ok">100% Local Storage</span>
    </header>
    <div className="ws-panel ws-data">
      <section className="ws-settings-section">
        <div className="ws-bar">
          <div>
            <h2 style={{ border: 0, padding: 0 }}>Appearance</h2>
            <p className="ws-card-sub">Choose a light or dark workspace.</p>
          </div>
          <div className="ws-segmented" role="group" aria-label="Workspace theme">
            <button type="button" aria-pressed={!dark} onClick={() => saveTheme("light")}>Light theme</button>
            <button type="button" aria-pressed={dark} onClick={() => saveTheme("dark")}>Dark theme</button>
          </div>
        </div>
      </section>

      <section className="ws-settings-section">
        <div className="ws-bar">
          <div>
            <h2>Workflow guidance</h2>
            <p className="ws-card-sub">Show a suggested next step as you work through a dataset.</p>
          </div>
          <div className="ws-segmented" role="group" aria-label="Workflow guidance">
            <button type="button" aria-pressed={guided} onClick={() => saveWorkspaceGuidance(true)}>Beginner</button>
            <button type="button" aria-pressed={!guided} onClick={() => saveWorkspaceGuidance(false)}>Advanced</button>
          </div>
        </div>
      </section>

      <section className="ws-settings-section">
        <div className="ws-bar">
          <div>
            <h2 style={{ border: 0, padding: 0 }}>Local storage</h2>
            <p className="ws-card-sub">See how many projects and files are saved in this browser.</p>
          </div>
        </div>
        {inventory && <dl className="ws-statistics">
          <div><dt>Projects</dt><dd>{inventory.projectCount}</dd></div>
          <div><dt>Datasets</dt><dd>{inventory.datasetCount}</dd></div>

          <div><dt>Dataset size</dt><dd>{inventory.recordedBytes.toLocaleString()} B</dd></div>
          <div><dt>Total browser storage</dt><dd>{estimate.usage !== undefined ? `${(estimate.usage / (1024 * 1024)).toFixed(2)} MB` : "Unavailable"}</dd></div>
        </dl>}
        <div className="ws-bar ws-settings-actions">
          <button className="ws-tool" disabled={busy || !project} onClick={() => void runCleanup()}>Clean orphaned files ({inventory?.pendingGarbage ?? 0})</button>
        </div>
      </section>

      <section className="ws-settings-section">
        <div className="ws-bar">
          <div>
            <h2 style={{ border: 0, padding: 0 }}>Assistant storage</h2>
            <p className="ws-card-sub">{gpuInfo}</p>
            <p className="ws-card-sub">Model caches detected: {modelCaches.length ? modelCaches.join(", ") : "None (no model weights downloaded)"}.</p>
          </div>
          <button className="ws-tool" disabled={busy || !modelCaches.length} onClick={() => void wipeModels()}>Clear cached AI models</button>
        </div>
      </section>

      <section className="ws-settings-section">
        <div className="ws-bar"><h2>Privacy</h2></div>
        <ul>
          <li>All dataset parsing, SQL queries, cleaning snapshots, charts, and PDF/XLSX/ZIP exports execute inside your browser using DuckDB-Wasm, IndexedDB, and OPFS.</li>
          <li>Static DuckDB-Wasm worker and extension assets are served from this application origin (<code>/duckdb/</code>); zero user data leaves your device.</li>
          <li>Optional WebLLM model weights are downloaded only after explicit consent in Smart Assistant and cached locally in browser storage.</li>
        </ul>
      </section>
      <section className="ws-settings-section">
        <details className="ws-settings-technical">
          <summary>Advanced storage details</summary>
          <p>Browser file storage (OPFS): {inventory?.opfsCount ?? "Unavailable"}. IndexedDB files: {inventory?.idbCount ?? "Unavailable"}.</p>
        </details>
      </section>
      <section className="ws-settings-section ws-danger-zone">
        <div className="ws-bar">
          <div><h2>Delete workspace data</h2><p className="ws-card-sub">Permanently clear all projects, datasets, dashboards, reports, and conversations from this browser.</p></div>
          <button className="ws-tool ws-danger" disabled={busy || !project} onClick={() => void wipeAllData()}>Delete all local data</button>
        </div>
      </section>
      {status && <p role="status" data-tone="success">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </>;
}
