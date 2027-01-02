/** The mobile shell has an inner scroll pane; desktop pages scroll the document. */
export const SCROLL_EDGE_TOLERANCE = 3

export function atScrollTop(element: HTMLElement) {
  for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
    if (parent.scrollTop > SCROLL_EDGE_TOLERANCE) return false
  }
  return window.scrollY <= SCROLL_EDGE_TOLERANCE
}

/** Bottom of the real mobile scroll pane, or the document on a wide screen. */
export function atScrollBottom(element: HTMLElement) {
  const pane = element.closest<HTMLElement>(".page-scroller")
  const scroller = pane && getComputedStyle(pane).display !== "contents" ? pane : document.scrollingElement
  return Boolean(
    scroller && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= SCROLL_EDGE_TOLERANCE
  )
}
