"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
  const generation = useRef(0);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const advanceGeneration = useCallback(() => ++generation.current, []);

  const refresh = useCallback(async () => {
    const current = advanceGeneration();
    try {
      const snapshot = await loadCatalog();
      if (current === generation.current) {
        setState(snapshot);
        setError("");
      }
    } catch (e) {
      if (current === generation.current) setError(String(e));
      throw e;
    }
  }, [advanceGeneration]);

  useEffect(() => {
    void refresh().catch(() => {});
    void collectGarbage().catch(() => {});
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel("cleanlytics-catalog");
        channel.onmessage = () => { void refresh().catch(() => {}); };
        channelRef.current = channel;
      } catch {
        channel = null;
      }
    }
    return () => {
      advanceGeneration();
      if (channelRef.current === channel) channelRef.current = null;
      channel?.close();
    };
  }, [advanceGeneration, refresh]);

  const changed = useCallback(async () => {
    await refresh();
    try {
      channelRef.current?.postMessage("refresh");
    } catch {
      /* Channel may be closed or unsupported. */
    }
  }, [refresh]);

  const select = useCallback(async (id: string) => {
    try {
      const projectId = (await loadCatalog()).project.id;
      await selectDataset(projectId, id);
      await changed();
    } catch (e) {
      setError(String(e));
    }
  }, [changed]);

  const save = useCallback(async (data: Dataset, file: File) => {
    const projectId = data.projectId ?? (await loadCatalog()).project.id;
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
      await editProject(projectId, (p) => ({ importHistory: [entry, ...(p.importHistory ?? [])].slice(0, 25) }));
    }
    await changed();
  }, [changed]);

  const saveUpload = useCallback(async (projectName: string, items: { dataset: Dataset; file: File }[]) => {
    const current = await loadCatalog();
    const saved = await saveUploadBatch(projectName, items, current.project.id);
    await changed();
    return saved;
  }, [changed]);

  const openProjectDataset = useCallback(async (projectId: string, datasetId: string) => {
    await changeProject("open", projectId);
    await selectDataset(projectId, datasetId);
    await changed();
  }, [changed]);

  const manage = useCallback(async (action: ProjectAction, id: string, name?: string) => {
    await changeProject(action, id, name);
    await changed();
  }, [changed]);

  const updateProject = useCallback(async (change: (p: Project) => Partial<Project>) => {
    const current = await loadCatalog();
    const updated = await editProject(current.project.id, change);
    await changed();
    return updated;
  }, [changed]);

  const restore = useCallback(async (file: File) => {
    const { importProjectBackup } = await import("@/lib/storage/backup");
    const restored = await importProjectBackup(file);
    await changed();
    return restored;
  }, [changed]);

  const value = useMemo(() => ({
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
  }), [state, error, select, save, saveUpload, openProjectDataset, manage, updateProject, restore, changed]);

  return <Context.Provider value={value}>
    {children}
  </Context.Provider>;
}

export function useDatasets() {
  const value = useContext(Context);
  if (!value) throw new Error("Missing DatasetProvider");
  return value;
}
