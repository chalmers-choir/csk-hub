/** The mobile shell has an inner scroll pane; desktop pages scroll the document. */
export function atScrollTop(element: HTMLElement) {
  for (let parent: HTMLElement | null = element; parent; parent = parent.parentElement) {
    if (parent.scrollTop > 1) return false
  }
  return window.scrollY <= 1
}
