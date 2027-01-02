import { useSuspenseQuery } from "@tanstack/react-query"
import { CommentSection } from "@/features/comments"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { eventPageQuery } from "../../queries"

/** Only the public discussion, never the private RSVP message or organizer controls. */
export function EventDiscussionScreen({ eventId }: { eventId: string }) {
  const { data: event } = useSuspenseQuery(eventPageQuery(eventId))
  return (
    <ContentPage stickyFooter>
      <h1 className="font-heading text-xl font-semibold wrap-anywhere">{event.title}</h1>
      <CommentSection key={event.id} kind="events" parentId={event.id} />
    </ContentPage>
  )
}
