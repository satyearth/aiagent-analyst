"use client";
import Link from "next/link";
import { useDatasets } from "./datasets";
export function DataModelView() {
  const { datasets } = useDatasets();
  return <><h1>Data Model</h1>{datasets.length ? <p>{datasets.length} datasets available for modeling in Milestone 6. <Link href="/workspace/analytics">Open Analytics</Link></p> : <Link className="ws-primary" href="/workspace/import-data">Import dataset</Link>}</>;
}
