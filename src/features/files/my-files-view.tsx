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
import { LoadingState } from "@/components/ui/state-notice";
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
  const [sort, setSort] = useState("recent");
  const [search,setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const backupInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void listAllCatalogWorkbooks()
      .then(res => { if (live) setCatalogView({ projects: res.projects, allDatasets: res.allDatasets }); })
      .catch(() => { if (live) setError("Saved workbooks could not be read. Try opening the library again."); });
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

    return out;
  }, [catalogView, projects, datasets, project]);

  const query = search.trim().toLowerCase();
  const visible = groups.filter(group => [group.title, group.project.name, ...group.items.map(item => shortDatasetLabel(item.latest))]
    .some(name => name.toLowerCase().includes(query))).sort((a,b) => {
    if (sort === "name") return a.project.name.localeCompare(b.project.name, undefined, { numeric: true });
    if (sort === "rows") return b.totalRows - a.totalRows;
    return b.project.opened - a.project.opened;
  });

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
          const base = group.title.replace(/\.[^.]+$/, "").trim();
          download(multiSheetWorkbookExport(sheets), `${base}-cleaned.xlsx`);
          setNotice(`Downloaded ${base}-cleaned.xlsx.`);
          return;
        }
      }
      const primary = group.items[0].latest;
      const blob = await exportRows(primary, "xlsx", new AbortController().signal, () => {});
      const base = group.title.replace(/\.[^.]+$/, "").trim();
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
    const next = await prompt("Rename saved work", targetProject.name, { action: "Save name", fieldLabel: "Name in My Files", message: "This changes the saved folder name. Original filenames stay the same." });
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
    const count = groups.filter(group => group.project.id === targetProject.id).length;
    const message = 'Delete "' + targetProject.name + '" and all ' + count + ' saved ' + (count === 1 ? 'workbook' : 'workbooks') + ', including cleaned versions and dashboards, from this browser?';
    if (!await confirm(message, "Delete file", true)) return;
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
    if (!project || !await confirm("Discard the unfinished upload? Your saved workbooks will stay in My Files.", "Discard upload", true)) return;
    await writeBeginnerUpload(project.id, undefined);
    setDraft(undefined);
    await refreshAll();
  }

  if (!project || !catalogView) return error
    ? <div className="bn-stack"><p role="alert">{error}</p><button className="ws-tool" onClick={() => { setError(""); setReloadTick(t => t+1); }}>Try again</button></div>
    : <LoadingState>Loading saved files…</LoadingState>;

  return (
    <div className="bn-page files-page">
      <header className="bn-header">
        <div>
          <h1>My Files</h1>
          <p>Workbooks saved in this browser.</p>
        </div>
        <div className="ws-bar-group">
          <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => backupInput.current?.click()}>
            Restore backup
          </button>
          <input hidden aria-label="Restore backup" ref={backupInput} type="file" accept=".zip,.analysislab.zip,.cleanlytics.zip" onChange={e => void importBackup(e.target.files?.[0])} />
          {groups.length > 0 && <Link className="ws-primary" href="/upload">Upload workbook</Link>}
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

      {groups.length > 0 && <div className="files-tools">
        <input className="files-search" aria-label="Search workbooks" type="search" placeholder="Search workbooks and sheets" value={search} onChange={event=>setSearch(event.target.value)}/>
        <label>Sort by <select value={sort} onChange={event=>setSort(event.target.value)}>
          <option value="recent">Last opened</option>
          <option value="name">Name</option>
          <option value="rows">Most rows</option>
        </select></label>
      </div>}
      {groups.length > 0 && !visible.length && <div className="bn-line">
        <p role="status">No workbooks match your search.</p>
        <button className="ws-tool" onClick={() => setSearch("")}>Clear search</button>
      </div>}
      {visible.length > 0 ? (
        <ul className="bn-list">
          {visible.map(group => {
            const primary = group.items[0].latest;
            const root = group.items[0].root;
            const isActiveGroup = group.project.id === project.id;
            const displayTitle = group.project.name === group.title.replace(/\.[^.]+$/, "").trim() ? group.title : group.project.name;
            return (
              <li key={group.key} className="bn-panel bn-stack" style={{ gap: "var(--space-3)" }}>
                <div className="bn-line">
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <Glyph name="spreadsheet" />
                      <h2>{displayTitle}</h2>
                      {group.isSample && <span className="ws-badge">Sample data</span>}
                      {isActiveGroup && <span className="ws-badge ws-badge-ok">Active</span>}
                    </div>
                    <p className="bn-soft">
                      {group.project.name !== group.title.replace(/\.[^.]+$/, "").trim() && <span className="files-source">{group.title}</span>}
                      {group.items.length} {group.items.length === 1 ? "sheet" : "sheets"} · {group.totalRows.toLocaleString()} rows · {group.hasCleaned ? "Cleaned" : "Original"} · Last opened {new Date(group.project.opened).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="bn-actions">
                    <button type="button" className="ws-primary" aria-label={group.hasCleaned?"Resume Cleaned Workbook":"Resume Original Workbook"} disabled={Boolean(busy)} onClick={() => void openTarget(group.project.id,primary.id,group.hasCleaned?"/cleaned":"/preview")}>Resume</button>
                    <details className="ws-action-menu">
                      <summary className="ws-tool" aria-label={`More actions for ${displayTitle}`}>More</summary>
                      <div className="ws-action-menu-list">
                        <button type="button" className="ws-tool" onClick={()=>void openTarget(group.project.id,primary.id,"/clean")}>Clean</button>
                        <button type="button" className="ws-tool" onClick={()=>void openTarget(group.project.id,primary.id,"/dashboard")}>Dashboard</button>
                        <button type="button" className="ws-tool" onClick={() => void downloadCleanedFile(group)}>{group.hasCleaned ? "Download cleaned Excel" : "Download Excel values"}</button>
                        <button type="button" className="ws-tool" onClick={() => void downloadOriginalFile(root, group.title)}>Download original</button>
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
                        onClick={() => void openTarget(group.project.id, latest.id, latest.parentId ? "/cleaned" : "/preview")}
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
      ) : groups.length ? null : (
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
