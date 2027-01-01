import { useSyncExternalStore } from "react"
import { isStyle, type Style } from "./styles"
import { isTheme, type Theme } from "./themes"

// The key the previous theme library used, so existing choices carry over. index.html reads it too.
const storageKey = "theme"
const styleStorageKey = "hub-style"

function readTheme(): Theme {
  try {
    const stored = localStorage.getItem(storageKey)
    return isTheme(stored) ? stored : "system"
  } catch {
    return "system"
  }
}

function readStyle(): Style {
  try {
    const stored = localStorage.getItem(styleStorageKey)
    return isStyle(stored) ? stored : "modern"
  } catch {
    return "modern"
  }
}

function systemDark() {
  return window.matchMedia("(prefers-color-scheme: dark)")
}

function applyTheme() {
  const theme = readTheme()
  const dark = theme === "dark" || (theme === "system" && systemDark().matches)
  document.documentElement.classList.toggle("dark", dark)
  document.documentElement.style.colorScheme = dark ? "dark" : "light"
  document.documentElement.dataset.style = readStyle()
}

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function setTheme(theme: Theme) {
  try {
    localStorage.setItem(storageKey, theme)
  } catch {}
  themeChanged()
}

function setStyle(style: Style) {
  try {
    localStorage.setItem(styleStorageKey, style)
  } catch {}
  themeChanged()
}

function themeChanged() {
  applyTheme()
  for (const listener of listeners) listener()
}

function storageChanged(event: StorageEvent) {
  if (event.key === storageKey || event.key === styleStorageKey || event.key === null) themeChanged()
}

/** This browser's theme choice, and a function to change it. */
export function useTheme() {
  return { theme: useSyncExternalStore(subscribe, readTheme), setTheme }
}

/** This browser's visual style, independent of its colour mode. */
export function useStyle() {
  return { style: useSyncExternalStore(subscribe, readStyle), setStyle }
}

/**
 * Applies this browser's theme choice, then keeps it applied as the system setting changes and
 * as other tabs change the choice. Returns a function that stops watching.
 */
export function watchTheme() {
  const system = systemDark()
  applyTheme()
  system.addEventListener("change", applyTheme)
  window.addEventListener("storage", storageChanged)
  return () => {
    system.removeEventListener("change", applyTheme)
    window.removeEventListener("storage", storageChanged)
  }
}
