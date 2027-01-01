import type { ReactNode } from "react"
import { Badge } from "@/shared/ui/base/badge"
import type { UpcomingEvent } from "../../queries"
import { StatusBadge } from "../../StatusBadge"
import { EventKind } from "../EventKind"

export function EventHeader({
  event,
  action
}: {
  event: Pick<UpcomingEvent, "title" | "type" | "rehearsalKind" | "status">
  action?: ReactNode
}) {
  const cancelled = event.status === "Cancelled"
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">
          <EventKind type={event.type} rehearsalKind={event.rehearsalKind} />
        </Badge>
        {cancelled ? <StatusBadge status={event.status} /> : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="min-w-0 flex-1 basis-48 font-heading text-3xl font-semibold leading-tight break-words sm:text-4xl">
          <span className={cancelled ? "text-muted-foreground line-through" : undefined}>{event.title}</span>
        </h1>
        {action}
      </div>
    </header>
  )
}
