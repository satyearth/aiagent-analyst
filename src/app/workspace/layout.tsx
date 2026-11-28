import type { ReactNode } from "react";
import { WorkspaceShell } from "./workspace-shell";
import "./workspace.css";

export const metadata = { title: "Workspace | Cleanlytics" };

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <WorkspaceShell>{children}</WorkspaceShell>;
}
