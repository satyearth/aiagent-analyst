"use client";

import { createContext, useContext, useEffect, useRef, useCallback, useState, type ReactNode } from "react";
import {
  changeProject,
  collectGarbage,
  editProject,
  loadCatalog,
  saveDataset,
  saveUploadBatch,
  selectDataset,
  type Dataset,
  type Project,
  type ProjectAction,
} from "@/lib/storage/catalog";
import type { ImportHistoryEntry } from "@/types/data";

const Context = createContext<{
  projects: Project[];
  project?: Project;
  projectStats: Record<string, { count: number; bytes: number }>;
  manage: (action: ProjectAction, id: string, name?: string) => Promise<void>;
  updateProject: (change: (p: Project) => Partial<Project>) => Promise<Project>;
  datasets: Dataset[];
  active?: Dataset;
  ready: boolean;
  error: string;
  select: (id: string) => Promise<void>;
  save: (data: Dataset, file: File) => Promise<void>;
  saveUpload: (projectName: string, items: { dataset: Dataset; file: File }[]) => Promise<{ project: Project; datasets: Dataset[] }>;
  openProjectDataset: (projectId: string, datasetId: string) => Promise<void>;
  restore: (file: File) => Promise<Project>;
  refreshAll: () => Promise<void>;
} | null>(null);

export function DatasetProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Awaited<ReturnType<typeof loadCatalog>>>();
  const [error, setError] = useState("");
  const generation=useRef(0);
  const advanceGeneration=useCallback(()=>++generation.current,[]);
  const refresh=useCallback(async()=>{
    const current=advanceGeneration();
    const snapshot=await loadCatalog();
    if(current===generation.current)setState(snapshot);
  },[advanceGeneration]);

  useEffect(() => {
    void refresh().catch(e => setError(String(e)));
    void collectGarbage().catch(() => {});
    const channel = new BroadcastChannel("cleanlytics-catalog");
    channel.onmessage = () => { void refresh().catch(e => setError(String(e))); };
    return () => { advanceGeneration(); channel.close(); };
  }, [advanceGeneration, refresh]);

  async function changed() {
    await refresh();
    const channel = new BroadcastChannel("cleanlytics-catalog");
    channel.postMessage("refresh");
    channel.close();
  }

  async function select(id: string) {
    try {
      const projectId = state?.project.id ?? (await loadCatalog()).project.id;
      await selectDataset(projectId, id);
      await changed();
      setError("");
    } catch (e) { setError(String(e)); }
  }

  async function save(data: Dataset, file: File) {
    const current = await loadCatalog();
    const projectId = data.projectId ?? current.project.id;
    await saveDataset(projectId, data, file);
    if (!data.parentId) {
      const entry: ImportHistoryEntry = {
        id: crypto.randomUUID(),
        datasetId: data.id,
        datasetName: data.name,
        fileName: file.name,
        format: data.format,
        sheet: data.sheet,
        rows: data.rowCount,
        columns: data.columns.length,
        bytes: file.size,
        fingerprint: data.fingerprint,
        importedAt: Date.now(),
      };
      await editProject(projectId, p => ({ importHistory: [entry, ...(p.importHistory ?? [])].slice(0, 25) }));
    }
    await changed();
  }

  async function saveUpload(projectName: string, items: { dataset: Dataset; file: File }[]) {
    const saved = await saveUploadBatch(projectName, items, state?.project.id);
    await changed();
    setError("");
    return saved;
  }

  async function openProjectDataset(projectId: string, datasetId: string) {
    await changeProject("open", projectId);
    await selectDataset(projectId, datasetId);
    await changed();
    setError("");
  }

  async function manage(action: ProjectAction, id: string, name?: string) {
    await changeProject(action, id, name);
    await changed();
  }

  async function updateProject(change: (p: Project) => Partial<Project>) {
    const current = await loadCatalog();
    const updated = await editProject(current.project.id, change);
    await changed();
    return updated;
  }

  async function restore(file: File) {
    const { importProjectBackup } = await import("@/lib/storage/backup");
    const restored = await importProjectBackup(file);
    await changed();
    return restored;
  }

  return <Context.Provider value={{
    datasets: state?.datasets ?? [],
    projects: state?.projects ?? [],
    projectStats: state?.projectStats ?? {},
    project: state?.project,
    active: state?.active,
    ready: !!state,
    error,
    select,
    save,
    saveUpload,
    openProjectDataset,
    manage,
    updateProject,
    restore,
    refreshAll: changed,
  }}>
    {children}
  </Context.Provider>;
}

export function useDatasets() {
  const value = useContext(Context);
  if (!value) throw new Error("Missing DatasetProvider");
  return value;
}
