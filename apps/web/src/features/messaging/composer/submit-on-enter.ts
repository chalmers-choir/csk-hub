import type { KeyboardEvent } from "react"

/** Shift+Enter still inserts a newline. On touch screens Return always does, as in iMessage: only the button sends. */
export function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>, pending: boolean) {
  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
  if (window.matchMedia("(hover: none)").matches) return

  event.preventDefault()

  if (!pending) event.currentTarget.form?.requestSubmit()
}
