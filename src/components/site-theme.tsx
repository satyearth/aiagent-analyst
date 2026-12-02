"use client";

import type { ReactNode } from "react";
import { Glyph } from "@/app/workspace/glyph";
import { saveTheme, useWorkspaceTheme } from "@/app/workspace/theme";

export function SiteTheme({ children }: { children: ReactNode }) {
  const dark = useWorkspaceTheme();
  return <div className="site" data-dark={dark}>{children}</div>;
}

export function SiteThemeButton() {
  const dark = useWorkspaceTheme();
  return <button type="button" className="button secondary site-theme-button" aria-label="Dark theme" aria-pressed={dark}
    title={dark ? "Switch to light theme" : "Switch to dark theme"} onClick={() => saveTheme(dark ? "light" : "dark")}>
    <Glyph name={dark ? "sun" : "moon"} />
  </button>;
}
