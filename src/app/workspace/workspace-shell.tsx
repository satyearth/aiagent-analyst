"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { Glyph } from "./glyph";
import { moduleGroups, modules, moduleUrl, type ModuleId } from "./modules";
import { saveTheme, saveWorkspaceGuidance, useWorkspaceGuidance, useWorkspaceTheme } from "./theme";
import { beginnerNavPages, beginnerPages, beginnerUrl, type BeginnerPage } from "./beginner-pages";

import { useDatasets } from "./datasets";
import { LoadingState } from "./workspace-state";
import { WorkspaceDialogs } from "./workspace-dialog";
import { WorkspaceGuide } from "./workspace-guide";
import { SelectSearch } from "./select-search";

function WorkspaceNavigation({ id, active, onNavigate }: { id: string; active: ModuleId; onNavigate?: () => void }) {
  return (
    <nav id={id} aria-label="Workspace modules">
      {moduleGroups.filter(group => !group.items.includes("settings")).map(group => (
        <div key={group.name} className="ws-nav-group" role="group" aria-label={group.name}>
          <p aria-hidden="true">{group.name}</p>
          {group.items.map(itemId => {
            const item = modules.find(m => m.id === itemId)!;
            return (
              <Link
                key={itemId}
                href={moduleUrl(itemId)}
                title={item.title}
                aria-label={item.title}
                aria-current={active === itemId ? "page" : undefined}
                onClick={onNavigate}
              >
                <Glyph name={itemId} />
                <span>{item.title}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function BeginnerNavigation({ id, active, onNavigate }: { id: string; active?: BeginnerPage; onNavigate?: () => void }) {
  const analysisStages = new Set<BeginnerPage>(["upload", "data", "fix", "insights", "dashboards", "reports"]);
  const normalizedActive = active && analysisStages.has(active) ? "upload" : active;
  return <nav id={id} aria-label="Beginner workspace" className="bn-nav">
    <div className="ws-nav-group">
      {beginnerNavPages.map(page => <Link key={page.id} href={beginnerUrl(page.id)} title={page.label}
        aria-label={page.label} aria-current={page.id === normalizedActive ? "page" : undefined} onClick={onNavigate}>
        <Glyph name={page.icon} /><span>{page.label}</span>
      </Link>)}
    </div>
  </nav>;
}

function WorkspaceFooter({ active, onNavigate }: { active: ModuleId; onNavigate?: () => void }) {
  return <footer className="ws-side-footer">
    <nav className="ws-nav-group" aria-label="Workspace preferences">
      <Link href={moduleUrl("settings")} title="Settings" aria-label="Settings" aria-current={active === "settings" ? "page" : undefined} onClick={onNavigate}>
        <Glyph name="settings" /><span>Settings</span>
      </Link>
    </nav>
    <span className="ws-side-pill" title="100% Local Engine"><Glyph name="shield" /><span>100% Local Engine</span></span>
  </footer>;
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { project, projects, manage, datasets, active: dataset, select, error } = useDatasets();
  const [switchError, setSwitchError] = useState("");
  const pathname = usePathname();
  const router = useRouter();
  const active = modules.find(m => moduleUrl(m.id) === pathname) ?? modules[0];
  const dark = useWorkspaceTheme();
  const guided = useWorkspaceGuidance();
  const beginner = guided ? beginnerPages.find(page => beginnerUrl(page.id) === pathname) : undefined;
  const beginnerNav = guided && (beginner || active.id === "settings");
  const breadcrumb = beginner ? { label: beginner.label, icon: beginner.icon } : { label: active.title, icon: active.id };
  const datasetLabels = useMemo(() => {
    const counts = new Map<string, number>();
    const seen = new Map<string, number>();
    for (const item of datasets) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    return datasets.map(item => {
      const order = (seen.get(item.name) ?? 0) + 1;
      seen.set(item.name, order);
      const label = counts.get(item.name) === 1
        ? item.name
        : item.name + " · " + order + " of " + counts.get(item.name) + " · " + item.rowCount.toLocaleString() + " rows";
      return { id: item.id, label };
    });
  }, [datasets]);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const desktop = matchMedia("(min-width: 901px)");
    function closeOnDesktop() {
      if (desktop.matches) drawer.current?.close();
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  function switchProject(id: string) {
    setSwitchError("");
    void manage("open", id).catch(err => setSwitchError(String(err)));
  }

  function switchMode() {
    const current = beginnerPages.find(page => beginnerUrl(page.id) === pathname);
    saveWorkspaceGuidance(!guided);
    if (!guided || current?.id === "home") router.push("/workspace");
    else if (current) router.push(moduleUrl(current.icon));
    if (drawer.current?.open) drawer.current.close();
  }

  function closeNavigation() {
    drawer.current?.close();
  }

  return (
    <div className="ws" data-dark={dark} data-guided={guided} data-collapsed={collapsed}>
      <a href="#workspace-content" className="skip">Skip to workspace content</a>
      <aside className="ws-side">
        <div className="ws-brand">
          <Brand compact={collapsed} />
          <button
            type="button"
            className="ws-collapse-btn"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-controls="workspace-navigation"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <Glyph name="collapse" />
          </button>
        </div>
        {beginnerNav ? <BeginnerNavigation id="workspace-navigation" active={beginner?.id} />
          : <WorkspaceNavigation id="workspace-navigation" active={active.id} />}
        <WorkspaceFooter active={active.id} />
      </aside>

      <div className="ws-frame">
        <div className="ws-sheet">
          <header className="ws-toolbar">
            <div className="ws-toolbar-left">
              <button
                aria-controls="workspace-mobile-navigation"
                aria-haspopup="dialog"
                aria-expanded={mobileOpen}
                aria-label="Toggle workspace navigation"
                className="ws-mobile ws-tool"
                onClick={() => {
                  drawer.current?.showModal();
                  setMobileOpen(true);
                }}
              >
                <Glyph name="menu" />
              </button>
              <nav className="ws-crumb" aria-label="Breadcrumb">
                <span className="ws-crumb-icon" aria-hidden="true"><Glyph name={breadcrumb.icon} /></span>
                <Link href="/workspace">Workspace</Link>
                <Glyph name="chevron" />
                <strong aria-current="page">{breadcrumb.label}</strong>
              </nav>
            </div>

            <div className="ws-tools">
              {(!beginnerNav || pathname === "/workspace/settings") && (
                <>
                  <div className="ws-select" title={project?.name ?? "Current project"}>
                    <Glyph name="projects" />
                    <span className="ws-select-value" aria-hidden="true">{project?.name ?? "Opening projects…"}</span>
                    <span className="ws-select-arrow" aria-hidden="true"><Glyph name="chevron" /></span>
                    <select
                      aria-label="Current project"
                      disabled={!project}
                      value={project?.id ?? ""}
                      onChange={e => switchProject(e.target.value)}
                    >
                      {projects.map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    {projects.length > 6 && <SelectSearch label="projects" choices={projects.map(item => ({ id: item.id, label: item.name }))} value={project?.id} change={switchProject} />}
                  </div>

                  <div className="ws-select" title={datasetLabels.find(item => item.id === dataset?.id)?.label ?? "Current dataset"}>
                    <Glyph name="database" />
                    <span className="ws-select-value" aria-hidden="true">
                      {dataset ? (dataset.workbookTableName ?? dataset.sheet ?? dataset.name) : "No dataset"}
                    </span>
                    <span className="ws-select-arrow" aria-hidden="true"><Glyph name="chevron" /></span>
                    <select
                      disabled={!datasets.length}
                      aria-label="Current dataset"
                      value={dataset?.id ?? ""}
                      onChange={e => void select(e.target.value)}
                    >
                      {!datasets.length && <option value="">No dataset</option>}
                      {datasetLabels.map(d => (
                        <option key={d.id} value={d.id} title={d.label}>{d.label}</option>
                      ))}
                    </select>
                    {datasets.length > 6 && <SelectSearch label="datasets" choices={datasetLabels} value={dataset?.id} change={id => void select(id)} />}
                  </div>
                </>
              )}

              <button type="button" className="ws-tool bn-mode" aria-label={guided ? "Switch to Advanced mode" : "Switch to Beginner mode"}
                title={guided ? "Switch to Advanced mode" : "Switch to Beginner mode"} onClick={switchMode}>
                {guided ? "Beginner" : "Advanced"}<Glyph name="chevron" />
              </button>
              <button
                type="button"
                className="ws-tool ws-theme-switch"
                aria-label="Dark theme"
                aria-pressed={dark}
                title={dark ? "Switch to light theme" : "Switch to dark theme"}
                onClick={() => saveTheme(dark ? "light" : "dark")}
              >
                <Glyph name={dark ? "sun" : "moon"} />
              </button>

              <span className="ws-local" title="Local only — datasets never leave this browser">
                <Glyph name="shield" />
                <span>Local only</span>
              </span>
            </div>
          </header>

          <main id="workspace-content" className="ws-content" data-module={beginner?.icon ?? active.id} data-beginner={Boolean(beginner)} tabIndex={-1}>
            {(switchError || error) && <p role="alert">{switchError || error}</p>}
            {project ? (
              <WorkspaceDialogs key={`${project.id}:${pathname}`}>
                {guided && !beginner && dataset && <WorkspaceGuide module={active.id} />}
                <div className="ws-module">{children}</div>
              </WorkspaceDialogs>
            ) : (
              !error && <LoadingState>Opening local workspace…</LoadingState>
            )}
          </main>
        </div>
      </div>

      <dialog
        id="workspace-mobile-navigation"
        ref={drawer}
        className="ws-nav-dialog"
        aria-label="Workspace navigation"
        onClose={() => setMobileOpen(false)}
        onClick={event => {
          if (event.target === event.currentTarget) drawer.current?.close();
        }}
      >
        <div className="ws-mobile-nav-inner">
          <div className="ws-brand">
            <Brand />
            <button className="ws-tool" aria-label="Close workspace navigation" onClick={() => drawer.current?.close()}>
              <Glyph name="close" />
            </button>
          </div>
          {beginnerNav ? <BeginnerNavigation id="workspace-mobile-modules" active={beginner?.id} onNavigate={closeNavigation} />
            : <WorkspaceNavigation id="workspace-mobile-modules" active={active.id} onNavigate={closeNavigation} />}
          <button type="button" className="ws-tool bn-mode-mobile" onClick={switchMode}>
            Switch to {guided ? "Advanced" : "Beginner"} mode
          </button>
          <WorkspaceFooter active={active.id} onNavigate={() => drawer.current?.close()} />
        </div>
      </dialog>
    </div>
  );
}
