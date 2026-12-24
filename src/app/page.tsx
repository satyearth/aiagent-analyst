"use client";

import dynamic from "next/dynamic";
import { DatasetProvider } from "@/providers/dataset-provider";
import "@/styles/app.css";
import "@/features/chat/chat.css";

const Workspace = dynamic(() => import("@/features/chat/workspace").then(m => m.Workspace), { ssr: false, loading: () => <p role="status">Opening Analyst…</p> });

export default function Home() {
  return <DatasetProvider><Workspace /></DatasetProvider>;
}
