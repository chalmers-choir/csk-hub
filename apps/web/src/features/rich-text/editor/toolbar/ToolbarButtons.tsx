import type { ReactNode } from "react"
import { Button } from "@/shared/ui/base/button"
import { Separator } from "@/shared/ui/base/separator"
import { Toggle } from "@/shared/ui/base/toggle"

/**
 * A toolbar button that reflects and toggles a formatting state. The click is cancelled
 * on `onMouseDown` so pressing it leaves the caret in the editor.
 */
export function ToolbarToggle({
  label,
  pressed,
  onPressed,
  children
}: {
  label: string
  pressed: boolean
  onPressed: () => void
  children: ReactNode
}) {
  return (
    <Toggle
      type="button"
      size="sm"
      aria-label={label}
      title={label}
      pressed={pressed}
      onMouseDown={(event) => event.preventDefault()}
      onPressedChange={onPressed}
    >
      {children}
    </Toggle>
  )
}

export function ToolbarAction({
  label,
  onAction,
  children
}: {
  label: string
  onAction: () => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label={label}
      title={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onAction}
    >
      {children}
    </Button>
  )
}

/** The separator in front of the first group stays hidden. */
export function ToolbarGroup({ children }: { children: ReactNode }) {
  return (
    <>
      <Separator orientation="vertical" className="mx-1 h-6 first:hidden" />
      {children}
    </>
  )
}
