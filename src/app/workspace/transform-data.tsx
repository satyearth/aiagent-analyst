"use client";
import Link from "next/link";
import { useDatasets } from "./datasets";
export function TransformData() {
  const { active } = useDatasets();
  return <><h1>Transform Data</h1>{active ? <p>Transformation workspace for {active.name} initializes in Milestone 5. <Link href="/workspace/data-model">Open Data Model</Link></p> : <Link className="ws-primary" href="/workspace/import-data">Import dataset</Link>}</>;
}
