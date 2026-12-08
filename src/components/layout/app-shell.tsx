"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode } from "react";
import { Brand } from "@/components/ui/brand";
import { Glyph } from "@/components/ui/glyph";
import { useDatasets } from "@/providers/dataset-provider";
import { saveTheme, useWorkspaceTheme } from "@/lib/storage/theme";
import { WorkspaceDialogs } from "@/components/ui/dialogs";
import { LoadingState } from "@/components/ui/state-notice";

type WorkflowStage = {
  id: "upload" | "preview" | "clean" | "dashboard" | "report";
  label: string;
  href: string;
};

const WORKFLOW_STAGES: WorkflowStage[] = [
  { id: "upload", label: "Upload", href: "/upload" },
  { id: "preview", label: "Preview", href: "/preview" },
  { id: "clean", label: "Clean", href: "/clean" },
  { id: "dashboard", label: "Dashboard", href: "/dashboard" },
  { id: "report", label: "Report", href: "/report" },
];

function resolveStageIndex(pathname: string): number {
  if (pathname === "/cleaned" || pathname.startsWith("/cleaned/")) return 2;
  return WORKFLOW_STAGES.findIndex(s => pathname === s.href || pathname.startsWith(s.href + "/"));
}

function StageBar({ pathname, hasData }: { pathname: string; hasData: boolean }) {
  const activeIdx = resolveStageIndex(pathname);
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
  const stageIdx = resolveStageIndex(pathname);
  const isWorkflow = stageIdx !== -1;
  const isFullWidth =
    pathname === "/preview"
    || pathname.startsWith("/preview/")
    || pathname === "/clean"
    || pathname.startsWith("/clean/")
    || pathname === "/cleaned"
    || pathname.startsWith("/cleaned/");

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
        className={isFullWidth ? "app-main app-main-wide app-main-workbook" : "app-main"}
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
