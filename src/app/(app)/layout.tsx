import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { DatasetProvider } from "@/app/workspace/datasets";
import "@/app/workspace/workspace.css";

export const metadata = {
  title: "Cleanlytics — Upload, Clean, Preview & Dashboard",
};

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <DatasetProvider>
      <AppShell>{children}</AppShell>
    </DatasetProvider>
  );
}
