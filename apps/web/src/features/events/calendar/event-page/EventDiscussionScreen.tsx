import { useSuspenseQuery } from "@tanstack/react-query"
import { CalendarDaysIcon } from "lucide-react"
import { useFormatter } from "@/core/i18n/translations"
import { CommentSection } from "@/features/comments"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { eventPageQuery } from "../../queries"
import { EventKind } from "../EventKind"

/** Give public discussion enough event context without copying private RSVP or organizer controls. */
export function EventDiscussionScreen({ eventId }: { eventId: string }) {
  const { data: event } = useSuspenseQuery(eventPageQuery(eventId))
  const format = useFormatter()
  return (
    <ContentPage stickyFooter>
      <header className="flex min-w-0 items-center gap-3 rounded-2xl border bg-card p-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted text-primary">
          <CalendarDaysIcon aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <h1 className="font-heading text-lg font-semibold leading-tight wrap-anywhere">{event.title}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <span>
              <EventKind type={event.type} rehearsalKind={event.rehearsalKind} />
            </span>
            <span aria-hidden="true">{"·"}</span>
            <time dateTime={event.startsAt.toISOString()}>
              {format.dateTime(event.startsAt, { dateStyle: "medium" })}
            </time>
          </div>
        </div>
      </header>
      <CommentSection key={event.id} kind="events" parentId={event.id} />
    </ContentPage>
  )
}
