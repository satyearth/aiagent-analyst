"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Brand } from "@/components/brand";
import { Glyph } from "./glyph";
import { modules, moduleUrl } from "./modules";
import { saveTheme, useWorkspaceTheme } from "./theme";

import { useDatasets } from "./datasets";

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { project, projects, manage, datasets, active: dataset, select, error } = useDatasets();
  const [switchError, setSwitchError] = useState("");
  const pathname = usePathname();
  const active = modules.find(m => moduleUrl(m.id) === pathname) ?? modules[0];
  const dark = useWorkspaceTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  return <div className="ws" data-dark={dark} data-collapsed={collapsed} data-open={mobileOpen}>
    <a href="#workspace-content" className="skip">Skip to workspace content</a>
    <aside className="ws-side">
      <div className="ws-brand"><Brand /></div>
      <nav id="workspace-navigation" aria-label="Workspace modules">
        {modules.map(m => <Link key={m.id} href={moduleUrl(m.id)} title={m.title} aria-label={m.title} aria-current={active.id === m.id ? "page" : undefined} onClick={() => setMobileOpen(false)}>
          <Glyph name={m.id} /><span>{m.title}</span>
        </Link>)}
      </nav>
      {dataset && <div className="ws-side-meta" title={dataset.name}><span>Active: {dataset.name}</span><small>{dataset.rowCount.toLocaleString()} rows × {dataset.columns.length} cols</small></div>}
      <button className="ws-collapse" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}><Glyph name="collapse" /><span>Collapse sidebar</span></button>
    </aside>
    <div className="ws-body">
      <header className="ws-toolbar">
        <button aria-controls="workspace-navigation" aria-expanded={mobileOpen} aria-label="Toggle workspace navigation" className="ws-mobile ws-tool" onClick={() => setMobileOpen(!mobileOpen)}><Glyph name="menu" /></button>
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
          <span className="ws-local"><Glyph name="shield" /> Local only</span>
        </div>
      </header>
      <main id="workspace-content" className="ws-content">{(switchError || error) && <p role="alert">{switchError || error}</p>}{project ? <div key={project.id}>{children}</div> : !error && <p role="status">Opening local workspace…</p>}</main>
    </div>
  </div>;
}
