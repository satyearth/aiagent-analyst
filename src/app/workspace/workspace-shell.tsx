"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { Glyph } from "./glyph";
import { moduleGroups, modules, moduleUrl, type ModuleId } from "./modules";
import { saveTheme, useWorkspaceTheme } from "./theme";

import { useDatasets } from "./datasets";
import { LoadingState } from "./workspace-state";
import { WorkspaceDialogs } from "./workspace-dialog";

function WorkspaceNavigation({ id, active, onNavigate }: { id: string; active: ModuleId; onNavigate?: () => void }) {
  return <nav id={id} aria-label="Workspace modules">
    {moduleGroups.map(group => <div key={group.name} className="ws-nav-group" role="group" aria-label={group.name}>
      <p aria-hidden="true">{group.name}</p>
      {group.items.map(id => {
        const item = modules.find(module => module.id === id)!;
        return <Link key={id} href={moduleUrl(id)} title={item.title} aria-label={item.title} aria-current={active === id ? "page" : undefined} onClick={onNavigate}>
          <Glyph name={id} /><span>{item.title}</span>
        </Link>;
      })}
    </div>)}
  </nav>;
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { project, projects, manage, datasets, active: dataset, select, error } = useDatasets();
  const [switchError, setSwitchError] = useState("");
  const pathname = usePathname();
  const active = modules.find(m => moduleUrl(m.id) === pathname) ?? modules[0];
  const dark = useWorkspaceTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const desktop = matchMedia("(min-width: 901px)");
    function closeOnDesktop() { if (desktop.matches) drawer.current?.close(); }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return <div className="ws" data-dark={dark} data-collapsed={collapsed}>
    <a href="#workspace-content" className="skip">Skip to workspace content</a>
    <aside className="ws-side">
      <div className="ws-brand"><Brand /></div>
      <WorkspaceNavigation id="workspace-navigation" active={active.id} />
      <button className="ws-collapse" title={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-controls="workspace-navigation" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><Glyph name="collapse" /><span>Collapse sidebar</span></button>
    </aside>
    <div className="ws-body">
      <header className="ws-toolbar">
        <button aria-controls="workspace-mobile-navigation" aria-haspopup="dialog" aria-expanded={mobileOpen} aria-label="Toggle workspace navigation" className="ws-mobile ws-tool" onClick={() => { drawer.current?.showModal(); setMobileOpen(true); }}><Glyph name="menu" /></button>
        <nav className="ws-crumb" aria-label="Breadcrumb"><Link href="/workspace">Workspace</Link><Glyph name="chevron" /><strong>{active.title}</strong></nav>
        <div className="ws-tools">
          <label className="ws-select"><Glyph name="projects" /><select aria-label="Current project" disabled={!project} value={project?.id ?? ""}
            onChange={e => { setSwitchError(""); void manage("open",e.target.value).catch(e => setSwitchError(String(e))); }}>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
          <label className="ws-select"><Glyph name="database" /><select disabled={!datasets.length} aria-label="Current dataset" value={dataset?.id ?? ""} onChange={e => void select(e.target.value)}>
            {!datasets.length && <option value="">No dataset</option>}
            {datasets.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select></label>
          <button className="ws-tool" aria-label="Dark theme" aria-pressed={dark} title={dark ? "Switch to light theme" : "Switch to dark theme"} onClick={() => saveTheme(dark ? "light" : "dark")}><Glyph name={dark ? "sun" : "moon"} /></button>
          <span className="ws-local" title="Local only"><Glyph name="shield" /><span>Local only</span></span>
        </div>
      </header>
      <main id="workspace-content" className="ws-content" data-module={active.id}>{(switchError || error) && <p role="alert">{switchError || error}</p>}{project ? <WorkspaceDialogs key={`${project.id}:${pathname}`}><div>{children}</div></WorkspaceDialogs> : !error && <LoadingState>Opening local workspace…</LoadingState>}</main>
    </div>
    <dialog id="workspace-mobile-navigation" ref={drawer} className="ws-nav-dialog" aria-label="Workspace navigation" onClose={() => setMobileOpen(false)} onClick={event => { if (event.target === event.currentTarget) drawer.current?.close(); }}>
      <div className="ws-mobile-nav-inner">
        <div className="ws-brand"><Brand /><button className="ws-tool" aria-label="Close workspace navigation" onClick={() => drawer.current?.close()}><Glyph name="close" /></button></div>
        <WorkspaceNavigation id="workspace-mobile-modules" active={active.id} onNavigate={() => drawer.current?.close()} />
      </div>
    </dialog>
  </div>;
}
