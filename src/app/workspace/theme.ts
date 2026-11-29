"use client";

import { useSyncExternalStore } from "react";

const themeKey = "cleanlytics.workspace.theme";
let temporaryTheme = "light";

export function readTheme() {
  try {
    return localStorage.getItem(themeKey) ?? temporaryTheme;
  } catch {
    return temporaryTheme;
  }
}

function subscribeTheme(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(themeKey, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(themeKey, callback);
  };
}

export function saveTheme(theme: "light" | "dark") {
  temporaryTheme = theme;
  try {
    localStorage.setItem(themeKey, theme);
  } catch {
    /* Keep session preference when storage is unavailable. */
  }
  window.dispatchEvent(new Event(themeKey));
}

export function useWorkspaceTheme() {
  return useSyncExternalStore(subscribeTheme, readTheme, () => "light") === "dark";
}
