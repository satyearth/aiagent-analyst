"use client";

import { Overview } from "./views";
import { BeginnerWorkspace } from "./beginner-workspace";
import { useWorkspaceGuidance } from "./theme";

export default function Workspace() {
  return useWorkspaceGuidance() ? <BeginnerWorkspace view="home" /> : <Overview />;
}
