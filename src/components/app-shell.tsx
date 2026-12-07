"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { Glyph } from "@/app/workspace/glyph";
import { useDatasets } from "@/app/workspace/datasets";
import { saveTheme, useWorkspaceTheme } from "@/app/workspace/theme";
import { WorkspaceDialogs } from "@/app/workspace/workspace-dialog";
import { LoadingState } from "@/app/workspace/workspace-state";

type WorkflowStage = {
  id: "upload" | "clean" | "preview" | "dashboard";
  label: string;
  href: string;
};

const WORKFLOW_STAGES: WorkflowStage[] = [
  { id: "upload", label: "Upload", href: "/upload" },
  { id: "clean", label: "Clean", href: "/clean" },
  { id: "preview", label: "Preview", href: "/preview" },
  { id: "dashboard", label: "Dashboard", href: "/dashboard" },
];

function StageBar({ pathname, hasData }: { pathname: string; hasData: boolean }) {
  const activeIdx = WORKFLOW_STAGES.findIndex(s => pathname === s.href || pathname.startsWith(s.href + "/"));
  if (activeIdx === -1) return null;

  return (
    <div className="app-stage-strip">
      <nav className="app-shell-container" aria-label="Workflow steps">
        <ol className="app-stages">
          {WORKFLOW_STAGES.map((stage, idx) => {
            const isCurrent = idx === activeIdx;
            const isPast = idx < activeIdx;
            const unlocked = stage.id === "upload" || hasData || isCurrent;
            const stateClass = isCurrent
              ? "app-stage app-stage-current"
              : isPast
                ? "app-stage app-stage-done"
                : unlocked
                  ? "app-stage"
                  : "app-stage app-stage-locked";

            return (
              <li key={stage.id} className={stateClass} aria-current={isCurrent ? "step" : undefined}>
                {idx > 0 && (
                  <span className="app-stage-sep" aria-hidden="true">
                    <Glyph name="chevron" />
                  </span>
                )}
                {unlocked ? (
                  <Link href={stage.href} className="app-stage-link">
                    <span className="app-stage-num">{isPast ? <Glyph name="check" /> : idx + 1}</span>
                    <span>{stage.label}</span>
                  </Link>
                ) : (
                  <span className="app-stage-link app-stage-disabled" aria-disabled="true">
                    <span className="app-stage-num">{idx + 1}</span>
                    <span>{stage.label}</span>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const dark = useWorkspaceTheme();
  const { project, active, error } = useDatasets();
  const isWorkflow = WORKFLOW_STAGES.some(s => pathname === s.href || pathname.startsWith(s.href + "/"));
  const isFullWidth = pathname === "/preview" || pathname.startsWith("/preview/");

  return (
    <div className="ws app-shell" data-dark={dark}>
      <a href="#app-main" className="skip">Skip to main content</a>

      <header className="app-header">
        <div className="app-shell-container app-header-inner">
          <div className="app-header-left">
            <Brand />
          </div>

          <nav className="app-top-nav" aria-label="Primary navigation">
            <Link
              href="/files"
              className="app-nav-link"
              aria-current={pathname === "/files" ? "page" : undefined}
            >
              My Files
            </Link>

            <button
              type="button"
              className="app-theme-btn"
              aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
              aria-pressed={dark}
              title={dark ? "Switch to light theme" : "Switch to dark theme"}
              onClick={() => saveTheme(dark ? "light" : "dark")}
            >
              <Glyph name={dark ? "sun" : "moon"} />
              <span className="app-theme-label">{dark ? "Light" : "Dark"}</span>
            </button>

            <Link
              href="/settings"
              className="app-nav-link"
              aria-current={pathname === "/settings" ? "page" : undefined}
            >
              Settings
            </Link>
          </nav>
        </div>
      </header>

      {isWorkflow && <StageBar pathname={pathname} hasData={Boolean(active)} />}

      <main
        id="app-main"
        className={isFullWidth ? "app-main app-main-wide" : "app-main"}
        tabIndex={-1}
      >
        {error && <p role="alert" className="bn-message">{error}</p>}
        {project ? (
          <WorkspaceDialogs key={`${project.id}:${pathname}`}>
            {children}
          </WorkspaceDialogs>
        ) : (
          !error && <LoadingState>Opening local storage…</LoadingState>
        )}
      </main>
    </div>
  );
}
