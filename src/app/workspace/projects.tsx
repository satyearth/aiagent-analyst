"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useDatasets } from "./datasets";
import type { ProjectAction } from "@/lib/data/catalog";
import { download } from "@/lib/data/download";
import { Glyph } from "./glyph";

export function Projects({ recent = false }: { recent?: boolean }) {
  const { confirm } = useWorkspaceDialog();
  const { projects, project, projectStats, datasets, active, manage, restore } = useDatasets();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [usage, setUsage] = useState<number>();
  const backupInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void navigator.storage?.estimate?.().then(estimate => { if (live) setUsage(estimate.usage); }).catch(() => {});
    return () => { live = false; };
  }, [datasets]);

  if (!project) return <p role="status">Opening local projects…</p>;

  async function run(action: ProjectAction, id: string) {
    setBusy(true); setError(""); setNotice("");
    try { await manage(action, id, name); setName(""); }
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

  const bytes = datasets.reduce((sum, d) => sum + (d.bytes ?? 0), 0);
  const shown = recent ? projects.slice(0, 5) : projects;

  return <>{!recent && <h1>Projects</h1>}<section className="ws-panel ws-data ws-controls" aria-label={recent ? "Recently opened projects" : "Local projects"}>
    {!recent && <div className="ws-bar">
      <div>
        <h2 style={{ border: 0, padding: 0 }}>{project.name}</h2>
        <p>{datasets.length} datasets · {bytes.toLocaleString()} recorded bytes{active && " · " + active.name + " · " + active.rowCount + " rows × " + active.columns.length + " columns"}</p>
      </div>
      {usage !== undefined && <span className="ws-badge">Origin storage: {(usage / (1024 * 1024)).toFixed(2)} MB</span>}
    </div>}

    <ul className="ws-project-list">
      {shown.map(p => {
        const stat = projectStats[p.id] ?? { count: 0, bytes: 0 };
        const isCurrent = p.id === project.id;
        return (
          <li key={p.id}>
            <button className="ws-project-row" disabled={busy} aria-label={p.name} aria-pressed={isCurrent} onClick={() => void run("open", p.id)}>
              <span className="ws-tile"><Glyph name="projects" /></span><span className="ws-project-name"><strong>{p.name}</strong>
                <small>{stat.count} {stat.count === 1 ? "dataset" : "datasets"} · {stat.bytes.toLocaleString()} B</small></span>
              <small className="ws-project-date">Opened {new Date(p.opened).toLocaleString()}</small>
              <span className="ws-project-end">{isCurrent && <span className="ws-badge ws-badge-ok">Active</span>}<Glyph name="chevron" /></span>
            </button>
          </li>
        );
      })}
    </ul>

    {!recent && <>
      <fieldset disabled={busy}><legend>Manage current project</legend>
        <input aria-label="Project name" placeholder="Project name" value={name} onChange={e => setName(e.target.value)} />
        <button className="ws-primary" disabled={!name.trim()} onClick={() => void run("create", project.id)}>Create project</button>
        <button disabled={!name.trim()} onClick={() => void run("rename", project.id)}>Rename</button>
        <button onClick={() => void run("duplicate", project.id)}>Duplicate</button>
        <button onClick={async () => { if (await confirm("Delete " + project.name + " and its " + datasets.length + " datasets?", "Delete project", true)) void run("delete", project.id); }}>Delete project</button>
      </fieldset>
      <fieldset disabled={busy}><legend>Local project backup and restore</legend>
        <button onClick={() => void exportBackup()}>Export backup (.zip)</button>
        <label>Restore backup<input ref={backupInput} type="file" accept=".zip,.cleanlytics.zip" onChange={e => void importBackup(e.target.files?.[0])} /></label>
      </fieldset>
      <h2>Datasets</h2>
      {datasets.map(d => (
        <p key={d.id}><strong>{d.name}</strong> · {d.format.toUpperCase()} · {d.rowCount.toLocaleString()} rows · {d.columns.length} columns · {d.backend} · {d.bytes?.toLocaleString() ?? "Unknown"} bytes{d.step ? ` · ${d.step.label}` : ""}</p>
      ))}
      {!datasets.length && <p>This project is empty. <Link href="/workspace/import-data">Import a dataset</Link></p>}
    </>}
    {busy && <p role="status">Updating project…</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </section></>;
}
