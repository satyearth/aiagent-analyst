"use client";

import { useWorkspaceDialog } from "./workspace-dialog";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useDatasets } from "./datasets";
import type { ProjectAction } from "@/lib/data/catalog";
import { download } from "@/lib/data/download";
import { Glyph } from "./glyph";

export function Projects({ recent = false, beginner = false }: { recent?: boolean; beginner?: boolean }) {
  const { confirm, prompt } = useWorkspaceDialog();
  const { projects, project, projectStats, datasets, active, manage, restore } = useDatasets();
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

  async function run(action: ProjectAction, id: string, name = "") {
    setBusy(true); setError(""); setNotice("");
    try { await manage(action, id, name); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function nameProject(action: "create" | "rename") {
    if (!project) return;
    const creating = action === "create";
    const title = creating ? "Create project" : "Rename project";
    const name = await prompt(title, creating ? "" : project.name, { action: title, fieldLabel: "Project name" });
    if (name?.trim()) await run(action, project.id, name);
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

  return <>
    {!recent && (
      <header className="ws-page-head">
        <div>
          <h1>{beginner ? "My Projects" : "Projects"}</h1>
          <p>{beginner ? "Open, organize, or back up projects saved in this browser." : "Create, switch, organize, and back up local browser projects."}</p>
        </div>
        <div className="ws-bar-group">
          {!beginner && usage !== undefined && <span className="ws-card-sub">Browser storage: {(usage / (1024 * 1024)).toFixed(2)} MB</span>}
          <button className="ws-primary" disabled={busy} onClick={() => void nameProject("create")}>Create project</button>
        </div>
      </header>
    )}
    <section className="ws-panel ws-data ws-controls" aria-label={recent ? "Recently opened projects" : "Local projects"}>
      {!recent && (
        <div className="ws-bar">
          <div>
            <h2 style={{ border: 0, padding: 0 }}>{project.name}</h2>
            <p className="ws-card-sub">
              {datasets.length} {datasets.length === 1 ? "table" : "tables"}
              {!beginner && ` · ${bytes.toLocaleString()} recorded bytes`}
              {active && ` · ${(active.workbookTableName ?? active.sheet ?? active.name)} (${active.rowCount.toLocaleString()} rows × ${active.columns.length} cols)`}
            </p>
          </div>
          {beginner && (
            <details className="ws-action-menu">
              <summary className="ws-tool">Actions</summary>
              <div className="ws-action-menu-list">
                <button className="ws-tool" disabled={busy} onClick={() => void nameProject("rename")}>Rename project</button>
                <button className="ws-tool" disabled={busy} onClick={() => void run("duplicate", project.id)}>Duplicate project</button>
                <button className="ws-tool" onClick={() => void exportBackup()}>Download backup (.zip)</button>
                <button className="ws-tool" onClick={() => backupInput.current?.click()}>Restore backup</button>
                <button className="ws-tool ws-danger" disabled={busy} onClick={async () => { if (await confirm("Delete " + project.name + " and its " + datasets.length + " datasets?", "Delete project", true)) void run("delete", project.id); }}>Delete project</button>
              </div>
              <input hidden aria-label="Restore backup" ref={backupInput} type="file" accept=".zip,.cleanlytics.zip" onChange={e => void importBackup(e.target.files?.[0])} />
            </details>
          )}
        </div>
      )}

      <ul className="ws-project-list">
        {shown.map(p => {
          const stat = projectStats[p.id] ?? { count: 0, bytes: 0 };
          const isCurrent = p.id === project.id;
          return (
            <li key={p.id}>
              <button className="ws-project-row" disabled={busy} aria-label={p.name} aria-pressed={isCurrent} onClick={() => void run("open", p.id)}>
                <span className="ws-tile"><Glyph name="projects" /></span><span className="ws-project-name"><strong>{p.name}</strong>
                  <small>{stat.count} {stat.count === 1 ? "table" : "tables"}{!beginner ? ` · ${stat.bytes.toLocaleString()} B` : ""}</small></span>
                <small className="ws-project-date">Opened {new Date(p.opened).toLocaleString()}</small>
                <span className="ws-project-end">{isCurrent && <span className="ws-badge ws-badge-ok">Active</span>}<Glyph name="chevron" /></span>
              </button>
            </li>
          );
        })}
      </ul>

      {!recent && !beginner && <>
        <div className="ws-management">
          <fieldset disabled={busy}>
            <legend>Manage project</legend>
            <button className="ws-tool" disabled={busy} onClick={() => void nameProject("rename")}>Rename</button>
            <button className="ws-tool" disabled={busy} onClick={() => void run("duplicate", project.id)}>Duplicate</button>
                     </fieldset>
          <fieldset disabled={busy}>
            <legend>Backup and restore</legend>
            <button className="ws-tool" onClick={() => void exportBackup()}>Export backup (.zip)</button>
            <button className="ws-tool" onClick={() => backupInput.current?.click()}>Restore backup</button>
            <input hidden aria-label="Restore backup" ref={backupInput} type="file" accept=".zip,.cleanlytics.zip" onChange={e => void importBackup(e.target.files?.[0])} />
          </fieldset>
        </div>
        <h2>Datasets in this project</h2>
        {datasets.length > 0 ? (
          <div className="ws-grid-scroll" style={{ maxHeight: 340 }}>
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Format</th>
                  <th>Shape</th>
                  <th>Storage</th>
                  <th>Size</th>
                </tr>
              </thead>
              <tbody>
                {datasets.map(d => (
                  <tr key={d.id}>
                    <td>
                      <strong>{d.name}</strong>
                      {d.step && <small>{d.step.label}</small>}
                    </td>
                    <td><span className="ws-badge">{d.format.toUpperCase()}</span></td>
                    <td>{d.rowCount.toLocaleString()} rows × {d.columns.length} cols</td>
                    <td>{d.backend?.toUpperCase() ?? "OPFS / IDB"}</td>
                    <td>{d.bytes?.toLocaleString() ?? "Unknown"} B</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ws-bar ws-dataset-empty">
            <p>This project is empty. Import a file to begin working with data.</p>
            <Link className="ws-tool" href="/workspace/import-data">Import a dataset</Link>
          </div>
        )}
        <div className="ws-bar ws-project-risk"><p>Deleting a project also deletes its datasets.</p>
          <button className="ws-tool ws-danger" disabled={busy} onClick={async () => { if (await confirm("Delete " + project.name + " and its " + datasets.length + " datasets?", "Delete project", true)) void run("delete", project.id); }}>Delete project</button>
        </div>
      </>}
      {!recent && beginner && <>
        <h2>Tables in this project</h2>
        {datasets.length > 0 ? (
          <div className="ws-grid-scroll" style={{ maxHeight: 340 }}>
            <table>
              <thead>
                <tr>
                  <th>Table</th>
                  <th>Workbook</th>
                  <th>Shape</th>
                </tr>
              </thead>
              <tbody>
                {datasets.map(d => (
                  <tr key={d.id}>
                    <td>
                      <strong>{d.workbookTableName ?? d.sheet ?? d.name}{d.parentId ? " (Cleaned)" : ""}</strong>
                      {d.step && <small> · {d.step.label}</small>}
                    </td>
                    <td>{d.workbookName ?? d.format.toUpperCase()}</td>
                    <td>{d.rowCount.toLocaleString()} rows × {d.columns.length} cols</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ws-bar ws-dataset-empty">
            <p>No tables imported yet. Upload a spreadsheet or data file to start.</p>
            <Link className="ws-primary" href="/workspace/beginner/upload">Upload Data</Link>
          </div>
        )}
      </>}
      {busy && <p role="status">Updating project…</p>}
      {notice && <p role="status" data-tone="success">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  </>;
}
