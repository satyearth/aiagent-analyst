"use client";
import Link from "next/link";
import { useDatasets } from "./datasets";
export function DataProfiling() {
  const { active } = useDatasets();
  return <><h1>Data Profiling</h1>{active ? <p>Profiling for {active.name} ({active.rowCount} rows) initializes in Milestone 3. <Link href="/workspace/cleaning-studio">Open Cleaning Studio</Link></p> : <Link className="ws-primary" href="/workspace/import-data">Import dataset</Link>}</>;
}
