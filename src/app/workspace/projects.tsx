"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useDatasets } from "./datasets";
import type { ProjectAction } from "@/lib/data/catalog";
import { download } from "@/lib/data/download";

export function Projects({ recent = false }: { recent?: boolean }) {
  const { projects, project, datasets, active, manage, restore } = useDatasets();
  const [name,setName] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [usage,setUsage] = useState<number>();
  const backupInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    void navigator.storage?.estimate?.().then(estimate => { if (live) setUsage(estimate.usage); }).catch(() => {});
    return () => { live = false; };
  }, [datasets]);
  if (!project) return <p role="status">Opening local projects…</p>;
  async function run(action: ProjectAction, id: string) {
    setBusy(true); setError(""); setNotice("");
    try { await manage(action,id,name); setName(""); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  async function exportBackup() {
    if (!project) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { exportProjectBackup } = await import("@/lib/data/backup");
      const { blob, filename } = await exportProjectBackup(project.id);
      download(blob, filename);
      setNotice("Backup archive downloaded locally.");
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  async function importBackup(file?: File) {
    if (!file) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const restored = await restore(file);
      setNotice(`Restored project "${restored.name}".`);
    } catch (e) { setError(String(e)); }
    finally {
      if (backupInput.current) backupInput.current.value = "";
      setBusy(false);
    }
  }
  const bytes = datasets.reduce((sum,d) => sum + (d.bytes ?? 0),0);
  return <>{!recent && <h1>Projects</h1>}<section className="ws-panel ws-data ws-controls">
    <h2>{project.name}</h2>
    <p>{datasets.length} datasets · {bytes.toLocaleString()} recorded bytes{active && " · " + active.name + " · " + active.rowCount + " rows × " + active.columns.length + " columns"}</p>
    {!recent && usage !== undefined && <p>Browser storage used across projects · {usage.toLocaleString()} bytes</p>}
    <fieldset disabled={busy}><legend>{recent ? "Recently opened" : "Open project"}</legend>
      {(recent ? projects.slice(0,5) : projects).map(p => <button className="ws-tool" key={p.id} aria-pressed={p.id === project.id}
        onClick={() => void run("open",p.id)}>{p.name}</button>)}</fieldset>
    {!recent && <><fieldset disabled={busy}><legend>Manage current project</legend>
      <input aria-label="Project name" placeholder="Project name" value={name} onChange={e => setName(e.target.value)} />
      <button disabled={!name.trim()} onClick={() => void run("create",project.id)}>Create project</button>
      <button disabled={!name.trim()} onClick={() => void run("rename",project.id)}>Rename</button>
      <button onClick={() => void run("duplicate",project.id)}>Duplicate</button>
      <button onClick={() => { if (confirm("Delete " + project.name + " and its " + datasets.length + " datasets?")) void run("delete",project.id); }}>Delete project</button>
    </fieldset><fieldset disabled={busy}><legend>Local project backup and restore</legend>
      <button onClick={() => void exportBackup()}>Export backup (.zip)</button>
      <label>Restore backup<input ref={backupInput} type="file" accept=".zip,.cleanlytics.zip" onChange={e => void importBackup(e.target.files?.[0])} /></label>
    </fieldset><h2>Datasets</h2>{datasets.map(d => <p key={d.id}><strong>{d.name}</strong> · {d.format.toUpperCase()} · {d.rowCount} rows · {d.columns.length} columns · {d.backend} · {d.bytes?.toLocaleString() ?? "Unknown"} bytes</p>)}
    {!datasets.length && <p>This project is empty. <Link href="/workspace/import-data">Import a dataset</Link></p>}</>}
    {busy && <p role="status">Updating project…</p>}{notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  </section></>;
}
