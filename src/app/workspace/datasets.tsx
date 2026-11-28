"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { loadCatalog, saveDataset, selectDataset, type Dataset } from "@/lib/data/catalog";

const Context = createContext<{
  datasets: Dataset[]; active?: Dataset; ready: boolean; error: string;
  select: (id: string) => Promise<void>;
  save: (data: Dataset, file: File) => Promise<void>;
} | null>(null);

export function DatasetProvider({ children }: { children: ReactNode }) {
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [id, setId] = useState("");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    loadCatalog().then(result => {
      if (live) {
        setDatasets(result.datasets);
        setId(result.active ?? result.datasets[0]?.id ?? "");
        setReady(true);
      }
    }).catch(e => { if (live) setError("Could not open local storage. " + e.message); });
    return () => { live = false; };
  }, []);
  async function select(id: string) {
    try { await selectDataset(id); setId(id); setError(""); }
    catch { setError("Could not save the dataset selection."); }
  }
  async function save(data: Dataset, file: File) {
    await saveDataset(data, file);
    setDatasets(list => [...list, data]);
    setId(data.id);
  }
  return <Context.Provider value={{ datasets, active: datasets.find(d => d.id === id), ready, error, select, save }}>
    {children}
  </Context.Provider>;
}
export function useDatasets() {
  const value = useContext(Context);
  if (!value) throw new Error("Missing DatasetProvider");
  return value;
}
