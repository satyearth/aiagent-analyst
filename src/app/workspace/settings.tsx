"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import { useCallback, useEffect, useState } from "react";
import { useDatasets } from "./datasets";
import { clearAllWorkspaceData, collectGarbage, storageInventory } from "@/lib/data/catalog";
import { saveTheme, useWorkspaceTheme } from "./theme";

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
    <h1>Settings</h1>
    <p className="ws-description">Manage appearance, local storage, optional WebGPU AI caches, and privacy controls.</p>
    <div className="ws-panel ws-data ws-controls">
      <section className="ws-settings-section"><h2>Appearance</h2>
      <fieldset>
        <legend>Workspace theme</legend>
        <button aria-pressed={!dark} onClick={() => saveTheme("light")}>Light theme</button>
        <button aria-pressed={dark} onClick={() => saveTheme("dark")}>Dark theme</button>
        <span>Active: {dark ? "Dark" : "Light"}</span>
      </fieldset></section>

      <section className="ws-settings-section"><h2>Local storage management</h2>
      {inventory && <dl className="ws-statistics">
        <div><dt>Projects</dt><dd>{inventory.projectCount}</dd></div>
        <div><dt>Datasets</dt><dd>{inventory.datasetCount}</dd></div>
        <div><dt>OPFS files</dt><dd>{inventory.opfsCount}</dd></div>
        <div><dt>IndexedDB blobs</dt><dd>{inventory.idbCount}</dd></div>
        <div><dt>Recorded dataset bytes</dt><dd>{inventory.recordedBytes.toLocaleString()} B</dd></div>
        <div><dt>Browser origin usage</dt><dd>{estimate.usage !== undefined ? `${(estimate.usage / (1024 * 1024)).toFixed(2)} MB` : "Unavailable"}</dd></div>
      </dl>}
      <fieldset disabled={busy || !project}>
        <legend>Storage maintenance</legend>
        <button onClick={() => void runCleanup()}>Clean orphaned files ({inventory?.pendingGarbage ?? 0})</button>
        <button className="ws-tool ws-danger" onClick={() => void wipeAllData()}>Delete all local data</button>
      </fieldset></section>

      <section className="ws-settings-section"><h2>Local AI model management</h2>
      <p>{gpuInfo}</p>
      <p>Model caches detected: {modelCaches.length ? modelCaches.join(", ") : "None (no model weights downloaded)"}.</p>
      <fieldset disabled={busy}>
        <legend>AI cache</legend>
        <button disabled={!modelCaches.length} onClick={() => void wipeModels()}>Clear cached AI models</button>
      </fieldset></section>

      <section className="ws-settings-section"><h2>Privacy &amp; network disclosure</h2>
      <ul>
        <li>All dataset parsing, SQL queries, cleaning snapshots, charts, and PDF/XLSX/ZIP exports execute inside your browser using DuckDB-Wasm, IndexedDB, and OPFS.</li>
        <li>Static DuckDB-Wasm worker and extension assets are served from this application origin (<code>/duckdb/</code>); zero user data leaves your device.</li>
        <li>Optional WebLLM model weights are downloaded only after explicit consent in Smart Assistant and cached locally in browser storage.</li>
      </ul></section>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </>;
}
