"use client";

import { useEffect, useSyncExternalStore } from "react";

const themeKey = "cleanlytics.workspace.theme";
export type ThemeChoice = "light" | "dark" | "system";
let temporaryTheme: ThemeChoice = "light";

export function readThemeChoice(): ThemeChoice {
  try {
    const val = localStorage.getItem(themeKey);
    if (val === "dark" || val === "light" || val === "system") return val;
    return temporaryTheme;
  } catch {
    return temporaryTheme;
  }
}

export function readTheme(): "light" | "dark" {
  const choice = readThemeChoice();
  if (choice === "system") {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }
  return choice;
}

function subscribeTheme(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== themeKey && event.key !== null) return;
    if (event.newValue === null) temporaryTheme = "light";
    callback();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(themeKey, callback);
  const mq = typeof window !== "undefined" ? window.matchMedia?.("(prefers-color-scheme: dark)") : undefined;
  mq?.addEventListener?.("change", callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(themeKey, callback);
    mq?.removeEventListener?.("change", callback);
  };
}

export function saveTheme(theme: ThemeChoice) {
  temporaryTheme = theme;
  try {
    localStorage.setItem(themeKey, theme);
  } catch {
    /* Keep session preference when storage is unavailable. */
  }
  window.dispatchEvent(new Event(themeKey));
}

export function useWorkspaceTheme() {
  const dark = useSyncExternalStore(subscribeTheme, readTheme, () => "light") === "dark";
  useEffect(() => {
    if (dark === (readTheme() === "dark")) delete document.documentElement.dataset.initialDark;
  }, [dark]);
  return dark;
}

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribeTheme, readThemeChoice, () => "light");
}
