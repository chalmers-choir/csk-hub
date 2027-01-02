import { AnimatePresence, motion } from "motion/react"
import { type FocusEvent, type KeyboardEvent, type ReactNode, useState } from "react"
import { cn } from "@/shared/utils"
import { springs } from "@/shared/ui/motion"

// Adapted from motion.dev's Clerk user button: the button and the open panel share a layoutId so
// Motion morphs one into the other.
// Keep the content reveal on the compositor as the shared-layout surface morphs.
export const reveal = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0, transition: { delay: 0.15, duration: 0.16 } },
  exit: { opacity: 0, y: 2, transition: { duration: 0.1 } }
} as const

// Module-level so React calls it once per mount, not on every render.
function focusOnMount(element: HTMLElement | null) {
  element?.focus({ preventScroll: true })
}

export interface MorphMenuProps {
  /** Shared by the button and the panel. Each menu needs its own, or Motion morphs between menus. */
  layoutId: string
  /** The accessible names of the closed button and of the open panel. */
  buttonLabel: string
  buttonDescription?: string
  panelLabel: string
  panelDescription?: string
  button: ReactNode
  buttonClassName?: string
  /** Where the panel opens from, and its width. */
  panelClassName: string
  /** The panel's contents. `close(true)` also hands focus back to the button. */
  children: (close: (focusButton?: boolean) => void) => ReactNode
}

/**
 * A round button that morphs into a panel and back. The panel closes on Escape, when focus leaves it, and, on small
 * screens, on a tap anywhere outside it.
 */
export function MorphMenu({
  layoutId,
  buttonLabel,
  buttonDescription,
  panelLabel,
  panelDescription,
  button,
  buttonClassName,
  panelClassName,
  children
}: MorphMenuProps) {
  const [open, setOpen] = useState(false)
  // Only Escape, or the menu itself asking, hands focus back to the button; other closes leave focus where it went.
  const [refocusButton, setRefocusButton] = useState(false)

  function close(focusButton = false) {
    setRefocusButton(focusButton)
    setOpen(false)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") close(true)
  }

  // Covers clicking outside and tabbing away. The panel is focusable, so clicks inside it keep focus within.
  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) close()
  }

  return (
    <>
      <div className="relative size-9">
        {open ? (
          // On small screens, a layer that catches taps and swipes outside the panel, so they close it rather than
          // press or scroll the page. Pressing it keeps focus in the panel, so the panel closes on the click rather than
          // on losing focus, by which time the layer could be gone and the click would go through.
          <div
            aria-hidden="true"
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => close()}
            className="pointer-events-auto fixed inset-0 z-40 touch-none md:hidden"
          />
        ) : null}
        <AnimatePresence initial={false}>
          {open ? (
            <motion.div
              key="open"
              role="dialog"
              aria-label={panelLabel}
              aria-description={panelDescription}
              layoutId={layoutId}
              transition={springs.morph}
              style={{ borderRadius: 24 }}
              ref={focusOnMount}
              tabIndex={-1}
              onKeyDown={handleKeyDown}
              onBlur={handleBlur}
              className={cn(
                "absolute z-50 touch-none overflow-hidden bg-popover p-1.5 text-popover-foreground shadow-lg ring-1 ring-foreground/5 outline-none dark:ring-foreground/10",
                panelClassName
              )}
            >
              {children(close)}
            </motion.div>
          ) : (
            <motion.button
              key="closed"
              type="button"
              layoutId={layoutId}
              transition={springs.morph}
              style={{ borderRadius: 999 }}
              ref={refocusButton ? focusOnMount : undefined}
              aria-label={buttonLabel}
              aria-description={buttonDescription}
              aria-expanded={false}
              onClick={() => setOpen(true)}
              // Not buttonVariants: its transition-all, active translate and border fight Motion's per-frame transforms.
              className={cn(
                "absolute inset-0 cursor-pointer outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
                buttonClassName
              )}
            >
              {button}
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </>
  )
}
