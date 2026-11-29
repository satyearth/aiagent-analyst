"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { changeProject, collectGarbage, type Project, type ProjectAction, loadCatalog, saveDataset, selectDataset, type Dataset } from "@/lib/data/catalog";

const Context = createContext<{
  projects: Project[]; project?: Project; projectStats: Record<string, { count: number; bytes: number }>;
  manage: (action: ProjectAction, id: string, name?: string) => Promise<void>;
  datasets: Dataset[]; active?: Dataset; ready: boolean; error: string;
  select: (id: string) => Promise<void>;
  save: (data: Dataset, file: File) => Promise<void>;
  restore: (file: File) => Promise<Project>;
  refreshAll: () => Promise<void>;
} | null>(null);

export function DatasetProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Awaited<ReturnType<typeof loadCatalog>>>();
  const [error, setError] = useState("");
  async function refresh() { setState(await loadCatalog()); }
  useEffect(() => {
    void loadCatalog().then(setState).catch(e => setError(String(e)));
    void collectGarbage().catch(() => {});
    const channel = new BroadcastChannel("cleanlytics-catalog");
    channel.onmessage = () => { void refresh().catch(e => setError(String(e))); };
    return () => channel.close();
  }, []);
  async function changed() {
    await refresh();
    const channel = new BroadcastChannel("cleanlytics-catalog");
    channel.postMessage("refresh");
    channel.close();
  }
  async function select(id: string) {
    try { await selectDataset(state!.project.id,id); await changed(); setError(""); }
    catch (e) { setError(String(e)); }
  }
  async function save(data: Dataset, file: File) {
    await saveDataset(state!.project.id,data,file);
    await changed();
  }
  async function manage(action: ProjectAction, id: string, name?: string) {
    await changeProject(action,id,name);
    await changed();
  }
  async function restore(file: File) {
    const { importProjectBackup } = await import("@/lib/data/backup");
    const restored = await importProjectBackup(file);
    await changed();
    return restored;
  }
  return <Context.Provider value={{ datasets: state?.datasets ?? [], projects: state?.projects ?? [], projectStats: state?.projectStats ?? {},
    project: state?.project, active: state?.active, ready: !!state, error, select, save, manage, restore, refreshAll: changed }}>
    {children}
  </Context.Provider>;
}
export function useDatasets() {
  const value = useContext(Context);
  if (!value) throw new Error("Missing DatasetProvider");
  return value;
}
