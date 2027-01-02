import { cn } from "@/shared/utils"

/**
 * Below `md` the conversation takes the whole visible screen, as a chat app does: `data-full-screen` hides the app's
 * header and quick-access bar, the messages scroll under a floating back button and name, and the composer sits at the
 * foot, just above the keyboard while it is open (`useVisibleViewport`). From `md` up it is the pane beside the inbox
 * (`MessagesLayout`): a title bar, the messages and the composer.
 */
export const screenClass =
  "flex w-full flex-col max-md:fixed max-md:inset-x-0 max-md:top-(--viewport-top) max-md:h-(--viewport-height) max-md:[--viewport-height:100dvh] max-md:[--viewport-top:0px] md:min-h-0 md:min-w-0 md:flex-1 md:overflow-hidden md:rounded-xl md:border md:bg-card"

/** On phones the back button, the name and the group controls float in a row over the messages. */
export const topBarClass =
  "max-md:absolute max-md:inset-x-0 max-md:top-0 max-md:z-10 max-md:grid max-md:grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] max-md:items-center max-md:gap-x-2 max-md:px-3 max-md:pointer-events-none max-md:pt-[calc(max(0.5rem,env(safe-area-inset-top))+0.25rem)] md:flex md:flex-wrap md:items-center md:border-b md:h-14 md:px-4"

/** Floating controls use a static surface over the top fade, without live backdrop blur. */
export const floatingClass =
  "max-md:pointer-events-auto max-md:relative max-md:rounded-full max-md:border max-md:border-border max-md:bg-background/90 max-md:shadow-sm"

/** On phones the whole pill, avatar and name, is the link to the member's profile. */
export const titlePillClass = cn(floatingClass, "flex min-w-0 items-center gap-2 max-md:h-10 max-md:pr-3.5 max-md:pl-2")

/** Above the Messages: the load-older button and the first day. On phones it clears the floating top bar. */
export const timelineTopClass =
  "flex flex-col px-2 pt-4 md:px-3 max-md:pt-[calc(max(0.5rem,env(safe-area-inset-top))+3.75rem)]"

/** The home indicator's room below the composer, dropped while typing: on a phone the keyboard then covers it. */
export const composerClass =
  "max-md:px-3 max-md:pt-2 max-md:pb-[max(0.5rem,env(safe-area-inset-bottom))] max-md:has-[[contenteditable=true]:focus]:pb-2 md:px-4 md:pb-4"

export const paneClass = "min-h-0 flex-1"

/** A Message's side of the timeline, which leaves room for the buttons beside the bubble. */
export const bubbleColumnClass = "w-fit! max-w-[88%] gap-0.5 pointer-fine:max-w-[min(88%,calc(100%-5rem))]"

/** Only sent bubbles and individual times move into the gutter; received messages and dividers stay put. */
export const timestampShiftClass =
  "max-md:[transform:var(--timestamp-shift,none)] motion-safe:transition-transform motion-safe:duration-150 group-data-[timestamps-dragging]/timeline:transition-none"

export const bubbleClass =
  "relative z-10 w-fit max-w-full rounded-2xl bg-muted px-3 py-1.5 group-data-[align=end]/message:bg-primary group-data-[align=end]/message:text-primary-foreground"

export const bubbleTextClass = "text-base leading-[1.4] whitespace-pre-wrap wrap-break-word"
