"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { original, readBeginnerUpload, writeBeginnerUpload, type BeginnerUploadDraft, type Dataset } from "@/lib/data/catalog";
import { download } from "@/lib/data/download";
import { page } from "@/lib/data/engine";
import { exportRows } from "@/lib/data/export";
import { shortDatasetLabel } from "./beginner-ui";
import { useDatasets } from "./datasets";
import { Glyph } from "./glyph";
import { useWorkspaceDialog } from "./workspace-dialog";

type WorkbookGroup = {
  key: string;
  title: string;
  items: { root: Dataset; latest: Dataset }[];
  hasCleaned: boolean;
  totalRows: number;
};

export function MyFiles() {
  const router = useRouter();
  const { confirm, prompt } = useWorkspaceDialog();
  const { projects, project, datasets, manage, restore, select, refreshAll } = useDatasets();

  const [draft, setDraft] = useState<BeginnerUploadDraft>();
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const backupInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    if (!project?.id) return;
    void readBeginnerUpload(project.id)
      .then(d => { if (live) setDraft(d?.files.length ? d : undefined); })
      .catch(() => {});
    return () => { live = false; };
  }, [project?.id]);

  const groups = useMemo<WorkbookGroup[]>(() => {
    const roots = datasets.filter(d => !d.parentId);
    const out: WorkbookGroup[] = [];
    for (const root of roots) {
      const versions = datasets
        .filter(d => d.id === root.id || d.rootOriginalId === root.id || d.parentId === root.id)
        .sort((a, b) => (b.step?.at ?? 0) - (a.step?.at ?? 0));
      const latest = versions[0] ?? root;
      const key = root.workbookName && root.fingerprint ? `${root.workbookName}::${root.fingerprint}` : root.id;
      const title = root.workbookName ?? root.name;
      const existing = out.find(g => g.key === key);
      const hasCleaned = Boolean(latest.parentId);
      if (existing) {
        existing.items.push({ root, latest });
        existing.hasCleaned ||= hasCleaned;
        existing.totalRows += latest.rowCount;
      } else {
        out.push({ key, title, items: [{ root, latest }], hasCleaned, totalRows: latest.rowCount });
      }
    }
    return out;
  }, [datasets]);

  async function openTarget(datasetId: string, route: "/clean" | "/preview" | "/dashboard") {
    setBusy("Opening spreadsheet…");
    setError("");
    try {
      await select(datasetId);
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
          const { multiSheetWorkbookExport } = await import("@/lib/data/xlsx");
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

  async function exportBackup() {
    if (!project) return;
    setBusy("Creating local backup…");
    setError("");
    setNotice("");
    try {
      const { exportProjectBackup } = await import("@/lib/data/backup");
      const { blob, filename } = await exportProjectBackup(project.id);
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
      setNotice(`Restored folder "${restored.name}".`);
    } catch (e) {
      setError(String(e));
    } finally {
      if (backupInput.current) backupInput.current.value = "";
      setBusy("");
    }
  }

  async function renameFolder() {
    if (!project) return;
    const next = await prompt("Rename folder", project.name, { action: "Save name", fieldLabel: "Folder name" });
    if (!next?.trim()) return;
    setBusy("Renaming folder…");
    try {
      await manage("rename", project.id, next.trim());
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function duplicateFolder() {
    if (!project) return;
    setBusy("Duplicating saved files…");
    try {
      await manage("duplicate", project.id);
      setNotice("Folder duplicated locally.");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }

  async function deleteFolder() {
    if (!project) return;
    if (!await confirm(`Delete folder "${project.name}" and its ${groups.length} saved ${groups.length === 1 ? "file" : "files"}?`, "Delete folder", true)) return;
    setBusy("Deleting folder…");
    try {
      await manage("delete", project.id);
      setNotice("Folder deleted from browser storage.");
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

  if (!project) return <p role="status">Loading saved files…</p>;

  return (
    <div className="bn-page">
      <header className="ws-page-head">
        <div>
          <h1>My Files</h1>
          <p>All Excel workbooks, CSV files, cleaned versions, and dashboards saved in this browser.</p>
        </div>
        <div className="ws-bar-group">
          <details className="ws-action-menu">
            <summary className="ws-tool">Folder actions</summary>
            <div className="ws-action-menu-list">
              <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void renameFolder()}>Rename folder</button>
              <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void duplicateFolder()}>Duplicate folder</button>
              <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void exportBackup()}>Download backup (.zip)</button>
              <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => backupInput.current?.click()}>Restore backup</button>
              {projects.length > 1 && (
                <button type="button" className="ws-tool ws-danger" disabled={Boolean(busy)} onClick={() => void deleteFolder()}>Delete folder</button>
              )}
            </div>
            <input hidden aria-label="Restore backup" ref={backupInput} type="file" accept=".zip,.cleanlytics.zip" onChange={e => void importBackup(e.target.files?.[0])} />
          </details>
          <Link className="ws-primary" href="/upload">Upload new file</Link>
        </div>
      </header>

      {projects.length > 1 && (
        <section className="bn-panel bn-line" aria-label="Saved folders">
          <div>
            <strong>Saved folders</strong>
            <p className="bn-soft">Switch between previous folders saved in this browser.</p>
          </div>
          <select
            aria-label="Current folder"
            value={project.id}
            onChange={e => void manage("open", e.target.value)}
          >
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </section>
      )}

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

      {groups.length > 0 ? (
        <ul className="bn-list">
          {groups.map(group => {
            const primary = group.items[0].latest;
            const root = group.items[0].root;
            return (
              <li key={group.key} className="bn-panel bn-stack" style={{ gap: "var(--space-3)" }}>
                <div className="bn-line">
                  <div>
                    <h2>{group.title}</h2>
                    <p className="bn-soft">
                      {group.items.length} {group.items.length === 1 ? "sheet" : "sheets"} · {group.totalRows.toLocaleString()} rows · {group.hasCleaned ? "Cleaned" : "Original"}
                    </p>
                  </div>
                  <div className="bn-actions">
                    <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void openTarget(primary.id, "/clean")}>
                      Clean
                    </button>
                    <button type="button" className="ws-tool" disabled={Boolean(busy)} onClick={() => void openTarget(primary.id, "/preview")}>
                      Cleaned Data
                    </button>
                    <button type="button" className="ws-primary" disabled={Boolean(busy)} onClick={() => void openTarget(primary.id, "/dashboard")}>
                      Dashboard
                    </button>
                    <details className="ws-action-menu">
                      <summary className="ws-tool">More</summary>
                      <div className="ws-action-menu-list">
                        <button type="button" className="ws-tool" onClick={() => void downloadCleanedFile(group)}>Download Cleaned Excel</button>
                        <button type="button" className="ws-tool" onClick={() => void downloadOriginalFile(root, group.title)}>Download Original</button>
                      </div>
                    </details>
                  </div>
                </div>

                {group.items.length > 1 && (
                  <div className="bn-wb-strip">
                    {group.items.map(({ root: itemRoot, latest }) => (
                      <button
                        key={itemRoot.id}
                        type="button"
                        className="bn-wb-tab"
                        onClick={() => void openTarget(latest.id, "/preview")}
                      >
                        <Glyph name="data-preview" />
                        <span>{shortDatasetLabel(itemRoot)}{latest.parentId ? " (Cleaned)" : ""}</span>
                        <small>{latest.rowCount.toLocaleString()}</small>
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <section className="bn-panel bn-line">
          <div>
            <h2>No files saved yet</h2>
            <p className="bn-soft">Upload an Excel workbook or CSV spreadsheet to get started locally.</p>
          </div>
          <Link className="ws-primary" href="/upload">Upload Excel or CSV</Link>
        </section>
      )}
    </div>
  );
}
