"use client";
import { ProviderSettings } from "./provider-settings";

import { useCallback, useEffect, useRef, useState } from "react";
import { clearAllWorkspaceData, collectGarbage, storageInventory } from "@/lib/storage/catalog";
import { download } from "@/lib/exports/download";
import { useDatasets } from "@/providers/dataset-provider";
import { saveTheme, useThemeChoice } from "@/lib/storage/theme";
import { useWorkspaceDialog } from "@/components/ui/dialogs";
import { LocalIntelligenceControl } from "@/components/ui/local-ai-toggle";

async function readDiagnostics() {
  const [inventory, estimate] = await Promise.all([
    storageInventory(),
    navigator.storage?.estimate?.().catch(() => ({})) ?? Promise.resolve({}),
  ]);
  return { inventory, estimate };
}


export function SettingsView() {
  const { confirm } = useWorkspaceDialog();
  const themeChoice = useThemeChoice();
  const { datasets, manage, restore, project } = useDatasets();
  const [estimate, setEstimate] = useState<{ usage?: number; quota?: number }>({});
  const [inventory, setInventory] = useState<Awaited<ReturnType<typeof storageInventory>>>();
  const [includeChats,setIncludeChats] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const backupInput = useRef<HTMLInputElement>(null);

  const applyDiagnostics = useCallback((d: Awaited<ReturnType<typeof readDiagnostics>>) => {
    setInventory(d.inventory);
    setEstimate(d.estimate);
  }, []);

  useEffect(() => {
    let live = true;
    readDiagnostics().then(d => { if (live) applyDiagnostics(d); }).catch(() => { if (live) setError("Storage usage is unavailable in this browser."); });
    return () => { live = false; };
  }, [datasets.length, applyDiagnostics]);

  async function runCleanup() {
    setBusy(true); setError(""); setStatus("");
    try {
      const removed = await collectGarbage();
      applyDiagnostics(await readDiagnostics());
      setStatus(removed ? `Cleaned ${removed} orphaned storage object(s).` : "No orphaned files found.");
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function exportBackup() {
    if (!project) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const { exportProjectBackup } = await import("@/lib/storage/backup");
      const { blob, filename } = await exportProjectBackup(project.id,includeChats);
      download(blob, filename);
      setStatus("Backup file downloaded locally.");
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function importBackup(file?: File) {
    if (!file) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const restored = await restore(file);
      setIncludeChats(false);
      applyDiagnostics(await readDiagnostics());
      setStatus(`Restored "${restored.name}" locally.`);
    } catch (e) { setError(String(e)); }
    finally {
      if (backupInput.current) backupInput.current.value = "";
      setBusy(false);
    }
  }

  async function wipeAllData() {
    if (!(await confirm("This permanently deletes workbooks, cleaned versions, conversations and dashboards from this browser.", "Clear saved data", true))) return;
    setBusy(true); setError(""); setStatus("");
    try {
      const engine = await import("@/lib/database/engine");
      await Promise.all(datasets.map(d => engine.discard(d.id).catch(() => {})));
      const fresh = await clearAllWorkspaceData();
      setIncludeChats(false);
      await manage("open", fresh.id);
      applyDiagnostics(await readDiagnostics());
      setStatus("All saved browser data has been cleared. Provider configurations are managed separately.");
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  return (
    <>
      <header className="bn-header">
        <div>
          <h1>Settings</h1>
          <p>Manage appearance, local files and optional features.</p>
        </div>

      </header>

      <div className="ws-panel ws-data settings-panel">
        <ProviderSettings />
        <section className="ws-settings-section">
          <div className="ws-bar">
            <div>
              <h2>Appearance</h2>
              <p className="ws-card-sub">Choose Light, Dark, or match your device setting.</p>
            </div>
            <div className="ws-segmented" role="group" aria-label="Theme">
              <button type="button" aria-pressed={themeChoice === "light"} onClick={() => saveTheme("light")}>Light</button>
              <button type="button" aria-pressed={themeChoice === "dark"} onClick={() => saveTheme("dark")}>Dark</button>
              <button type="button" aria-pressed={themeChoice === "system"} onClick={() => saveTheme("system")}>System</button>
            </div>
          </div>
        </section>

        <section className="ws-settings-section">
          <div className="ws-bar">
            <div>
              <h2>Browser storage</h2>
              <p className="ws-card-sub">Saved work stays in this browser. Keep a backup before clearing site data.</p>
            </div>
          </div>
          <details className="storage-details">
            <summary>Storage details and cleanup</summary>
          {inventory && (
            <dl className="ws-statistics">
              <div><dt>Folders</dt><dd>{inventory.projectCount}</dd></div>
              <div><dt>Tables</dt><dd>{inventory.datasetCount}</dd></div>
              <div><dt>Saved size</dt><dd>{(inventory.recordedBytes / (1024 * 1024)).toFixed(2)} MB</dd></div>
              <div><dt>Browser usage</dt><dd>{estimate.usage !== undefined ? `${(estimate.usage / (1024 * 1024)).toFixed(2)} MB` : "Unavailable"}</dd></div>
            </dl>
          )}
          <div className="ws-bar ws-settings-actions">
            <button className="ws-tool" disabled={busy || !project} onClick={() => void runCleanup()}>
              Remove unused files ({inventory?.pendingGarbage ?? 0})
            </button>
          </div>
          </details>
        </section>

        <section className="ws-settings-section">
          <div className="ws-bar">
            <div>
              <h2>Backup &amp; Restore</h2>
              <p className="ws-card-sub">Save a ZIP backup of <strong>{project?.name ?? "your current folder"}</strong> or restore a previous backup.</p>
            </div>
            <div className="bn-actions">
              <label><input type="checkbox" checked={includeChats} onChange={e=>setIncludeChats(e.target.checked)} /> Include conversations and snapshots linked entirely to current versions in this folder</label>
              <button type="button" className="ws-tool" disabled={busy || !project} onClick={() => void exportBackup()}>Download backup</button>
              <button type="button" className="ws-tool" disabled={busy} onClick={() => backupInput.current?.click()}>Restore backup</button>
              <input hidden aria-label="Restore backup file" ref={backupInput} type="file" accept=".zip,.analysislab.zip,.cleanlytics.zip" onChange={e => void importBackup(e.target.files?.[0])} />
            </div>
          </div>
        </section>

        <section className="ws-settings-section">
          <div className="ws-bar">
            <div>
              <h2>Enhanced local intelligence</h2>
              <p className="ws-card-sub">Optional AI explains results on this device. Download a model only if you want to use it.</p>
            </div>
          </div>
          <LocalIntelligenceControl showClearCache />
        </section>

        <section className="ws-settings-section">
          <div className="ws-bar"><h2>Privacy</h2></div>
          <ul>
            <li>Your browser reads, cleans and analyzes your workbook on this device.</li>
            <li>External planning sends the question and displayed fields only after approval. Your files stay in the browser.</li>
            <li>Analyst build <code>{process.env.NEXT_PUBLIC_ANALYST_BUILD}</code></li>
          </ul>
        </section>

        <section className="ws-settings-section ws-danger-zone">
          <div className="ws-bar">
            <div>
              <h2>Clear saved data</h2>
              <p className="ws-card-sub">Permanently erase saved files, cleaned versions, conversations and dashboards. Delete credentials separately in AI provider.</p>
            </div>
            <button className="ws-tool ws-danger" disabled={busy || !project} onClick={() => void wipeAllData()}>Clear saved data</button>
          </div>
        </section>

        {status && <p role="status" data-tone="success">{status}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </>
  );
}
