import { afterEach, describe, expect, test } from "bun:test"
import { registerDom } from "@test/dom"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const { useTheme, useStyle, watchTheme } = await import("./theme")

/** Stands in for the operating system's light or dark setting. */
function systemPrefers(scheme: "light" | "dark") {
  let dark = scheme === "dark"
  const listeners = new Set<() => void>()
  const media = {
    get matches() {
      return dark
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener)
  }
  window.matchMedia = () => media as unknown as MediaQueryList
  return {
    change(next: "light" | "dark") {
      dark = next === "dark"
      for (const listener of listeners) listener()
    }
  }
}

const html = () => document.documentElement
let stopWatching = () => {}
let root: Root | undefined
let shown: ReturnType<typeof useTheme>
let shownStyle: ReturnType<typeof useStyle>

function ThemeReader() {
  shown = useTheme()
  shownStyle = useStyle()
  return null
}

async function showTheme() {
  root = createRoot(document.body.appendChild(document.createElement("div")))
  await act(async () => root?.render(<ThemeReader />))
}

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  stopWatching()
  localStorage.clear()
  html().className = ""
  html().style.colorScheme = ""
  delete html().dataset.style
})

describe("the theme", () => {
  test("is the stored choice, whatever the system prefers", () => {
    systemPrefers("light")
    localStorage.setItem("theme", "dark")
    stopWatching = watchTheme()
    expect(html().classList.contains("dark")).toBe(true)
    expect(html().style.colorScheme).toBe("dark")
  })

  test("follows the system setting while the choice is system", () => {
    const system = systemPrefers("light")
    stopWatching = watchTheme()
    expect(html().classList.contains("dark")).toBe(false)
    expect(html().style.colorScheme).toBe("light")

    system.change("dark")
    expect(html().classList.contains("dark")).toBe(true)
    system.change("light")
    expect(html().classList.contains("dark")).toBe(false)
  })

  test("a choice is stored, shown and applied at once", async () => {
    systemPrefers("light")
    stopWatching = watchTheme()
    await showTheme()
    expect(shown.theme).toBe("system")

    await act(async () => shown.setTheme("dark"))
    expect(shown.theme).toBe("dark")
    expect(localStorage.getItem("theme")).toBe("dark")
    expect(html().classList.contains("dark")).toBe(true)
  })

  test("a choice made in another tab is shown and applied here", async () => {
    systemPrefers("light")
    stopWatching = watchTheme()
    await showTheme()

    localStorage.setItem("theme", "dark")
    await act(async () => window.dispatchEvent(new StorageEvent("storage", { key: "theme", newValue: "dark" })))
    expect(shown.theme).toBe("dark")
    expect(html().classList.contains("dark")).toBe(true)
  })
})

describe("the visual style", () => {
  test("defaults to Modern, including unknown saved styles", async () => {
    systemPrefers("light")
    localStorage.setItem("hub-style", "unknown-style")
    stopWatching = watchTheme()
    await showTheme()
    expect(shownStyle.style).toBe("modern")
    expect(html().dataset.style).toBe("modern")
  })

  test("changes immediately and independently of the colour mode", async () => {
    const system = systemPrefers("light")
    stopWatching = watchTheme()
    await showTheme()
    await act(async () => shownStyle.setStyle("retro"))
    expect(shownStyle.style).toBe("retro")
    expect(localStorage.getItem("hub-style")).toBe("retro")
    expect(html().dataset.style).toBe("retro")
    expect(shown.theme).toBe("system")

    system.change("dark")
    expect(html().dataset.style).toBe("retro")
    expect(html().classList.contains("dark")).toBe(true)
    await act(async () => shownStyle.setStyle("modern"))
    expect(html().dataset.style).toBe("modern")
    expect(html().classList.contains("dark")).toBe(true)
  })

  test("reflects a style choice from another tab", async () => {
    systemPrefers("dark")
    stopWatching = watchTheme()
    await showTheme()
    localStorage.setItem("hub-style", "retro")
    await act(async () => window.dispatchEvent(new StorageEvent("storage", { key: "hub-style", newValue: "retro" })))
    expect(shownStyle.style).toBe("retro")
    expect(html().dataset.style).toBe("retro")
    expect(html().classList.contains("dark")).toBe(true)
  })
})
