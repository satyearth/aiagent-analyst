"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  listAllCatalogWorkbooks,
  original,
  readBeginnerUpload,
  writeBeginnerUpload,
  type BeginnerUploadDraft,
  type Dataset,
  type Project,
} from "@/lib/storage/catalog";
import { download } from "@/lib/exports/download";
import { page } from "@/lib/database/engine";
import { exportRows } from "@/lib/exports/export";
import { shortDatasetLabel } from "@/components/ui/workbook-tabs";
import { useDatasets } from "@/providers/dataset-provider";
import { Glyph } from "@/components/ui/glyph";
import { useWorkspaceDialog } from "@/components/ui/dialogs";

type WorkbookGroup = {
  key: string;
  project: Project;
  title: string;
  items: { root: Dataset; latest: Dataset }[];
  hasCleaned: boolean;
  isSample: boolean;
  totalRows: number;
};

export function MyFilesView() {
  const router = useRouter();
  const { confirm, prompt } = useWorkspaceDialog();
  const { projects, project, datasets, manage, restore, openProjectDataset, refreshAll } = useDatasets();

  const [catalogView, setCatalogView] = useState<{ projects: Project[]; allDatasets: Dataset[] }>();
  const [reloadTick, setReloadTick] = useState(0);
  const [draft, setDraft] = useState<BeginnerUploadDraft>();
  const [search,setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const backupInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void listAllCatalogWorkbooks()
      .then(res => { if (live) setCatalogView({ projects: res.projects, allDatasets: res.allDatasets }); })
      .catch(() => {});
    if (project?.id) {
      void readBeginnerUpload(project.id)
        .then(d => { if (live) setDraft(d?.files.length ? d : undefined); })
        .catch(() => {});
    }
    return () => { live = false; };
  }, [project?.id, projects.length, datasets.length, reloadTick]);

  const groups = useMemo<WorkbookGroup[]>(() => {
    const allProj = catalogView?.projects ?? projects;
    const allDs = catalogView?.allDatasets ?? datasets;
    const projById = new Map(allProj.map(p => [p.id, p]));
    const roots = allDs.filter(d => !d.parentId);
    const out: WorkbookGroup[] = [];

    for (const root of roots) {
      const ownerProject = projById.get(root.projectId ?? project?.id ?? "") ?? project;
      if (!ownerProject) continue;
      const versions = allDs
        .filter(d => (d.id === root.id || d.rootOriginalId === root.id || d.parentId === root.id))
        .sort((a, b) => (b.step?.at ?? 0) - (a.step?.at ?? 0));
      const latest = versions[0] ?? root;
      const key = root.workbookName && root.fingerprint
        ? `${ownerProject.id}::${root.workbookName}::${root.fingerprint}`
        : `${ownerProject.id}::${root.id}`;
      const title = root.workbookName ?? root.name;
      const existing = out.find(g => g.key === key);
      const hasCleaned = Boolean(latest.parentId);
      const isSample = Boolean(root.retailDemo || ownerProject.name === "Retail Sales Demo");
      if (existing) {
        existing.items.push({ root, latest });
        existing.hasCleaned ||= hasCleaned;
        existing.isSample ||= isSample;
        existing.totalRows += latest.rowCount;
      } else {
        out.push({
          key,
          project: ownerProject,
          title,
          items: [{ root, latest }],
          hasCleaned,
          isSample,
          totalRows: latest.rowCount,
        });
      }
    }

    // Keep user uploads above sample data and most recently opened first
    return out.sort((a, b) => Number(a.isSample) - Number(b.isSample) || b.project.opened - a.project.opened);
  }, [catalogView, projects, datasets, project]);

  async function openTarget(targetProjectId: string, datasetId: string, route: "/clean" | "/preview" | "/cleaned" | "/dashboard" | "/report") {
    setBusy("Opening spreadsheet…");
    setError("");
    try {
      await openProjectDataset(targetProjectId, datasetId);
      router.push(route);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function downloadOriginalFile(root: Dataset, title: string) {
    setBusy("Preparing original file…");
    setError("");
    setNotice("");
    try {
      download(await original(root), title);
      setNotice(`Downloaded ${title}.`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function downloadCleanedFile(group: WorkbookGroup) {
    setBusy("Preparing Excel download…");
    setError("");
    setNotice("");
    try {
      if (group.items.length > 1) {
        const totalCells = group.items.reduce((s, { latest }) => s + latest.rowCount * latest.columns.length, 0);
        if (totalCells <= 200000 && group.items.every(({ latest }) => latest.rowCount <= 1048575 && latest.columns.length <= 16384)) {
          const { multiSheetWorkbookExport } = await import("@/lib/exports/xlsx");
          const sheets = [];
          for (const { latest } of group.items) {
            const res = await page(latest, { search: "", filters: [], sorting: [], offset: 0, limit: latest.rowCount });
            sheets.push({
              name: shortDatasetLabel(latest),
              columns: latest.columns.map(c => c.name),
              types: latest.columns.map(c => c.type),
              rows: res.rows,
              freezeHeader: true,
              autoFilter: true,
            });
          }
          const base = group.title.replace(/\.[^.]+$/, "");
          download(multiSheetWorkbookExport(sheets), `${base}-cleaned.xlsx`);
          setNotice(`Downloaded ${base}-cleaned.xlsx.`);
          return;
        }
      }
      const primary = group.items[0].latest;
      const blob = await exportRows(primary, "xlsx", new AbortController().signal, () => {});
      const base = group.title.replace(/\.[^.]+$/, "");
      download(blob, `${base}-cleaned.xlsx`);
      setNotice(`Downloaded ${base}-cleaned.xlsx.`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function exportBackup(targetProject: Project) {
    setBusy("Creating local backup…");
    setError("");
    setNotice("");
    try {
      const { exportProjectBackup } = await import("@/lib/storage/backup");
      const { blob, filename } = await exportProjectBackup(targetProject.id);
      download(blob, filename);
      setNotice("Backup archive downloaded locally.");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function importBackup(file?: File) {
    if (!file) return;
    setBusy("Restoring backup…");
    setError("");
    setNotice("");
    try {
      const restored = await restore(file);
      setNotice(`Restored "${restored.name}".`);
    } catch (e) {
      setError(String(e));
    } finally {
      if (backupInput.current) backupInput.current.value = "";
      setBusy("");
    }
  }

  async function renameFolder(targetProject: Project) {
    const next = await prompt("Rename file folder", targetProject.name, { action: "Save name", fieldLabel: "Name" });
    if (!next?.trim()) return;
    setBusy("Renaming…");
    try {
      await manage("rename", targetProject.id, next.trim());
      setReloadTick(t => t + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function duplicateFolder(targetProject: Project) {
    setBusy("Duplicating saved files…");
    try {
      await manage("duplicate", targetProject.id);
      setReloadTick(t => t + 1);
      setNotice("Saved copy created locally.");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function deleteFolder(targetProject: Project, title: string) {
    if (!await confirm(`Delete "${title}" from browser storage?`, "Delete file", true)) return;
    setBusy("Deleting…");
    try {
      await manage("delete", targetProject.id);
      setReloadTick(t => t + 1);
      setNotice(`Deleted "${title}".`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function discardDraft() {
    if (!project) return;
    await writeBeginnerUpload(project.id, undefined);
    setDraft(undefined);
    await refreshAll();
  }

  if (!project || !catalogView) return <p role="status">Loading saved files…</p>;

  return (
    <div className="bn-page">
      <header className="ws-page-head">
        <div>
          <h1>My Files</h1>
          <p>Workbooks saved in this browser.</p>
        </div>
        <div className="ws-bar-group">
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => backupInput.current?.click()}>
            Restore backup
          </button>
          <input hidden aria-label="Restore backup" ref={backupInput} type="file" accept=".zip,.cleanlytics.zip" onChange={e => void importBackup(e.target.files?.[0])} />
          <Link className="ws-primary" href="/upload">Upload workbook</Link>
        </div>
      </header>

      {draft && (
        <section className="bn-panel bn-line">
          <div>
            <h2>Unfinished upload</h2>
            <p className="bn-soft">{draft.files.length} staged {draft.files.length === 1 ? "file" : "files"} ready to resume.</p>
          </div>
          <div className="bn-actions">
            <Link className="ws-primary" href="/upload">Resume upload</Link>
            <button type="button" className="ws-tool" onClick={() => void discardDraft()}>Discard</button>
          </div>
        </section>
      )}

      {busy && <p role="status" className="bn-message">{busy}</p>}
      {notice && <p role="status" className="bn-message">{notice}</p>}
      {error && <p role="alert" className="bn-message">{error}</p>}

      {groups.length>0 && <input className="files-search" aria-label="Search workbooks" type="search" placeholder="Search workbooks" value={search} onChange={event=>setSearch(event.target.value)}/>}
      {groups.length>0 && !groups.some(g=>g.title.toLowerCase().includes(search.trim().toLowerCase())) && <p role="status">No workbooks match your search.</p>}
      {groups.length > 0 ? (
        <ul className="bn-list">
          {groups.filter(g=>g.title.toLowerCase().includes(search.trim().toLowerCase())).map(group => {
            const primary = group.items[0].latest;
            const root = group.items[0].root;
            const isActiveGroup = group.project.id === project.id;
            return (
              <li key={group.key} className="bn-panel bn-stack" style={{ gap: "var(--space-3)" }}>
                <div className="bn-line">
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <h2>{group.title}</h2>
                      {group.isSample && <span className="ws-badge">Sample data</span>}
                      {isActiveGroup && <span className="ws-badge ws-badge-ok">Active</span>}
                    </div>
                    <p className="bn-soft">
                      {group.items.length} {group.items.length === 1 ? "sheet" : "sheets"} · {group.totalRows.toLocaleString()} rows · {group.hasCleaned ? "Cleaned" : "Original"} · Last opened {new Date(group.project.opened).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="bn-actions">
                    <button type="button" className="ws-primary" aria-label={group.hasCleaned?"Resume Cleaned Workbook":"Resume Original Workbook"} disabled={Boolean(busy)} onClick={() => void openTarget(group.project.id,primary.id,group.hasCleaned?"/cleaned":"/preview")}>Resume</button>
                    <details className="ws-action-menu">
                      <summary className="ws-tool">More</summary>
                      <div className="ws-action-menu-list">
                        <button className="ws-tool" onClick={()=>void openTarget(group.project.id,primary.id,"/clean")}>Clean</button>
                        <button className="ws-tool" onClick={()=>void openTarget(group.project.id,primary.id,"/dashboard")}>Dashboard</button>
                        <button type="button" className="ws-tool" onClick={() => void downloadCleanedFile(group)}>Download Cleaned Excel</button>
                        <button type="button" className="ws-tool" onClick={() => void downloadOriginalFile(root, group.title)}>Download Original</button>
                        <button type="button" className="ws-tool" onClick={() => void renameFolder(group.project)}>Rename</button>
                        <button type="button" className="ws-tool" onClick={() => void duplicateFolder(group.project)}>Duplicate</button>
                        <button type="button" className="ws-tool" onClick={() => void exportBackup(group.project)}>Download backup (.zip)</button>
                        <button type="button" className="ws-tool ws-danger" onClick={() => void deleteFolder(group.project, group.title)}>Delete</button>
                      </div>
                    </details>
                  </div>
                </div>

                {group.items.length > 1 && (
                  <details><summary>View sheets</summary><div className="bn-wb-strip">
                    {group.items.map(({ root: itemRoot, latest }) => (
                      <button
                        key={itemRoot.id}
                        type="button"
                        className="bn-wb-tab"
                        onClick={() => void openTarget(group.project.id, latest.id, "/preview")}
                      >
                        <Glyph name="table" />
                        <span>{shortDatasetLabel(itemRoot)}{latest.parentId ? " (Cleaned)" : ""}</span>
                        <small>{latest.rowCount.toLocaleString()}</small>
                      </button>
                    ))}
                  </div></details>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <section className="bn-panel bn-line">
          <div>
            <h2>No files saved yet</h2>
            <p className="bn-soft">Open a workbook to see it here.</p>
          </div>
          <Link className="ws-primary" href="/upload">Upload Excel</Link>
        </section>
      )}
    </div>
  );
}
