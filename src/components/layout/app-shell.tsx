"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, type ReactNode } from "react";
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
            const isPast = hasData && idx < activeIdx;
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
                {unlocked ? (
                  <Link href={stage.href} className="app-stage-link">
                    <span className="app-stage-num" aria-hidden="true">{isPast ? <Glyph name="check" /> : idx + 1}</span>
                    <span>{stage.label}</span>{isPast && <span className="sr-only"> completed</span>}
                  </Link>
                ) : (
                  <span className="app-stage-link app-stage-disabled" aria-disabled="true" title="Open a workbook to use this step">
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
  useLayoutEffect(() => {
    // Start each stage at its heading. Worksheet scrolling is owned by the grid.
    if (!window.location.hash) window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname]);
  useEffect(()=>{
    const menu="details:is(.db-actions,.ws-action-menu,.db-filter-menu)";
    function outside(event:Event){
      document.querySelectorAll<HTMLDetailsElement>(menu+"[open]").forEach(el=>{
        if(!el.contains(event.target as Node)) el.open=false;
      });
    }
    function keys(event:KeyboardEvent){
      const el=(event.target as Element).closest<HTMLDetailsElement>(menu);
      if(!el?.open)return;
      const summary=el.querySelector("summary");
      if(event.key==="Escape"){el.open=false;summary?.focus();return;}
      if(!["ArrowDown","ArrowUp"].includes(event.key) || event.target instanceof HTMLInputElement && event.target.type !== "checkbox")return;
      const buttons=Array.from(el.querySelectorAll<HTMLElement>("button:enabled, a[href], input[type=checkbox]:enabled"));
      if(!buttons.length)return;
      event.preventDefault();
      const i=buttons.indexOf(event.target as HTMLButtonElement);
      buttons[i<0 ? event.key==="ArrowDown"?0:buttons.length-1 : (i+buttons.length+(event.key==="ArrowDown"?1:-1))%buttons.length]?.focus();
    }
    function place(el: EventTarget | null){
      if(!(el instanceof HTMLDetailsElement) || !el.matches(menu) || !el.open)return;
      const popup=el.querySelector("div");
      if(!popup)return;
      popup.style.translate = "";
      popup.style.maxHeight = "";
      if (getComputedStyle(popup).position !== "absolute") return;
      const anchor = el.querySelector("summary")?.getBoundingClientRect();
      if (!anchor) return;
      const header = document.querySelector(".app-header")?.getBoundingClientRect().bottom ?? 0;
      const above = anchor.top - header - 12;
      const below = innerHeight - anchor.bottom - 12;
      const flip = popup.offsetHeight > below && above > below;
      const room = flip ? above : below;
      if (room > 0 && room < popup.offsetHeight) popup.style.maxHeight = room + "px";
      const r = popup.getBoundingClientRect();
      const x = Math.max(8 - r.left, Math.min(0, document.documentElement.clientWidth - 8 - r.right));
      const y = flip ? anchor.top - r.bottom - 4 : anchor.bottom - r.top + 4;
      popup.style.translate = x + "px " + y + "px";
    }
    const toggle = (event: Event) => place(event.target);
    const resize = () => document.querySelectorAll(menu+"[open]").forEach(place);
    window.addEventListener("resize", resize);
    document.addEventListener("toggle",toggle,true);
    document.addEventListener("pointerdown",outside);
    document.addEventListener("focusin",outside);
    document.addEventListener("keydown",keys);
    return ()=>{
      window.removeEventListener("resize",resize);
      document.removeEventListener("toggle",toggle,true);
      document.removeEventListener("pointerdown",outside);
      document.removeEventListener("focusin",outside);
      document.removeEventListener("keydown",keys);
    };
  },[]);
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
    <div className="ws app-shell" data-dark={dark} data-workbook={isFullWidth}>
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
        {project || pathname === "/sources" ? (
          <WorkspaceDialogs key={pathname === "/settings" ? pathname : `${project?.id}:${pathname}`}>
            {children}
          </WorkspaceDialogs>
        ) : (
          !error && <LoadingState>Opening local storage…</LoadingState>
        )}
      </main>
    </div>
  );
}
