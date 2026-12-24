import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { DatasetProvider } from "@/providers/dataset-provider";
import "@/styles/app.css";

export const metadata = {
  title: "Analyst — Your Personal AI Data Analyst",
};

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <DatasetProvider>
      <AppShell>{children}</AppShell>
    </DatasetProvider>
  );
}
