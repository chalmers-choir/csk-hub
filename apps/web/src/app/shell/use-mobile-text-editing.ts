import { useLocation } from "@tanstack/react-router"
import { useEffect } from "react"
import { PAGE_SCROLLER } from "./PageScroller"

const TEXT_INPUT_TYPES = new Set(["text", "search", "email", "tel", "url", "password", "number"])
const KEYBOARD_THRESHOLD = 80
const GAP = 12

function focusedEditor() {
  const element = document.activeElement
  if (!(element instanceof HTMLElement)) return null
  if (element.isContentEditable) return element
  if (element instanceof HTMLTextAreaElement && !element.readOnly && !element.disabled) return element
  if (
    element instanceof HTMLInputElement &&
    TEXT_INPUT_TYPES.has(element.type) &&
    !element.readOnly &&
    !element.disabled
  )
    return element
  return null
}

function editingRect(element: HTMLElement) {
  const selection = window.getSelection()
  if (element.isContentEditable && selection?.focusNode && element.contains(selection.focusNode)) {
    const caret = document.createRange()
    caret.setStart(selection.focusNode, selection.focusOffset)
    caret.collapse(true)
    const bounds = caret.getBoundingClientRect()
    if (bounds.height > 0) return bounds
  }
  return element.getBoundingClientRect()
}

export function revealDelta(target: Pick<DOMRect, "top" | "bottom">, top: number, bottom: number) {
  if (bottom <= top) return 0
  if (target.top < top + GAP) return target.top - top - GAP
  // Large textareas may be taller than the visible pane. The browser scrolls inside them.
  if (target.bottom - target.top > bottom - top - 2 * GAP)
    return target.top >= bottom - GAP ? target.top - top - GAP : 0
  if (target.bottom > bottom - GAP) return target.bottom - bottom + GAP
  return 0
}

/** The mobile shell's page scrolls independently from the window. Old Safari pans the visual
 * viewport instead of resizing the layout; reserve its covered area inside the pane and keep
 * the insertion point (not the entire rich-text editor) visible. */
export function useMobileTextEditing() {
  const pathname = useLocation({ select: (location) => location.pathname })
  useEffect(() => {
    const small = window.matchMedia("(width < 48rem)")
    const viewport = window.visualViewport
    const body = document.body
    let frame = 0
    let width = window.innerWidth
    let restingHeight = viewport?.height ?? window.innerHeight
    let keyboardSeen = false

    function update() {
      frame = 0
      const editor = small.matches ? focusedEditor() : null
      const height = viewport?.height ?? window.innerHeight
      if (width !== window.innerWidth) {
        width = window.innerWidth
        restingHeight = height
        keyboardSeen = false
      }
      restingHeight = Math.max(restingHeight, height)
      const keyboardVisible = restingHeight - height > KEYBOARD_THRESHOLD
      if (!editor) {
        keyboardSeen = false
      } else if (keyboardVisible) {
        keyboardSeen = true
      }
      // Hide immediately on focus, but restore if the software keyboard is dismissed
      // without blurring the field (for example with Android's back button).
      const editing = Boolean(editor && (!keyboardSeen || keyboardVisible))
      body.toggleAttribute("data-mobile-text-editing", editing)

      const pane = document.querySelector<HTMLElement>(PAGE_SCROLLER)
      if (!editor || !editing || !pane?.contains(editor) || pane.querySelector("[data-full-screen]")) {
        body.style.removeProperty("--mobile-keyboard-overlap")
        body.style.removeProperty("--mobile-keyboard-inset")
        return
      }
      if (viewport && viewport.scale > 1.01) {
        body.style.removeProperty("--mobile-keyboard-overlap")
        body.style.removeProperty("--mobile-keyboard-inset")
        return
      }

      const visibleTop = viewport?.offsetTop ?? 0
      const visibleBottom = visibleTop + height
      const bounds = pane.getBoundingClientRect()
      const overlap = Math.max(0, bounds.bottom - visibleBottom)
      if (pane.closest("[data-detail-viewport]")) {
        // The reading screen already follows the visual viewport. Inline editors still need
        // to scroll their caret into view, but must not reserve the keyboard twice.
        body.style.removeProperty("--mobile-keyboard-overlap")
        body.style.removeProperty("--mobile-keyboard-inset")
      } else {
        body.style.setProperty("--mobile-keyboard-overlap", `${overlap + GAP}px`)
        body.style.setProperty("--mobile-keyboard-inset", `${overlap}px`)
      }
      const delta = revealDelta(
        editingRect(editor),
        Math.max(bounds.top, visibleTop),
        Math.min(bounds.bottom, visibleBottom)
      )
      if (delta) pane.scrollTop += delta
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    document.addEventListener("focusin", schedule)
    document.addEventListener("focusout", schedule)
    document.addEventListener("input", schedule)
    document.addEventListener("selectionchange", schedule)
    window.addEventListener("resize", schedule)
    small.addEventListener("change", schedule)
    viewport?.addEventListener("resize", schedule)
    viewport?.addEventListener("scroll", schedule)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("focusin", schedule)
      document.removeEventListener("focusout", schedule)
      document.removeEventListener("input", schedule)
      document.removeEventListener("selectionchange", schedule)
      window.removeEventListener("resize", schedule)
      small.removeEventListener("change", schedule)
      viewport?.removeEventListener("resize", schedule)
      viewport?.removeEventListener("scroll", schedule)
      body.removeAttribute("data-mobile-text-editing")
      body.style.removeProperty("--mobile-keyboard-overlap")
      body.style.removeProperty("--mobile-keyboard-inset")
    }
  }, [pathname])
}
