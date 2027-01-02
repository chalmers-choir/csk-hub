import { Link, useNavigate } from "@tanstack/react-router"
import { Eye } from "lucide-react"
import type { OfficialEventType } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { buttonVariants } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { eventListLink, officialTypeOfForm } from "../editor-links"
import { updateEventMutation } from "../mutations"
import { type EventEditor, eventEditorQuery } from "../queries"
import { StatusBadge } from "../StatusBadge"
import { EventForm } from "./EventForm"
import { EventLifecycle } from "./EventLifecycle"
import { FormSkeleton } from "./NewEventScreen"

/** An Event's management page: its lifecycle and the form. */
export function EventScreen({
  eventId,
  adminType = null
}: {
  eventId: string
  /** The official type whose Admin page this is on, if any. */
  adminType?: OfficialEventType | null
}) {
  const { data: editor } = useSuspenseQuery(eventEditorQuery(eventId))
  const t = useTranslations("Events")
  const navigate = useNavigate()
  const officialType = officialTypeOfForm(editor.values, editor.options.groups)
  const withoutGroup = useWithoutGroup(editor, officialType)

  const form = (
    <EventForm
      mutation={updateEventMutation(editor.id)}
      initial={editor.values}
      options={editor.options}
      officialType={officialType}
      withoutGroup={withoutGroup}
      unsavedSlot={editor.id}
      submitLabel={t("editPage.submit")}
      onSaved={() => {
        if (editor.status !== "Draft") {
          void navigate({ to: "/events/$eventId", params: { eventId: editor.id }, ignoreBlocker: true })
        }
      }}
      cancel={editor.status !== "Draft" ? { to: "/events/$eventId", params: { eventId: editor.id } } : undefined}
    />
  )

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="flex flex-wrap items-center gap-2 font-heading text-3xl font-semibold break-words">
            <span className={editor.status === "Cancelled" ? "line-through" : undefined}>{editor.title}</span>
            <StatusBadge status={editor.status} />
          </h1>
          {editor.status !== "Draft" ? (
            <Link
              to="/events/$eventId"
              params={{ eventId: editor.id }}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Eye aria-hidden="true" />
              {t("editPage.view")}
            </Link>
          ) : null}
        </div>
      </div>
      <EventLifecycle
        eventId={editor.id}
        title={editor.title}
        status={editor.status}
        impact={editor.impact}
        list={eventListLink(adminType)}
      />
      {form}
    </main>
  )
}

/** Names who organises the Event without a Group, which is whoever created it. Only they can take a Group off. */
function useWithoutGroup({ values, creator }: EventEditor, officialType: OfficialEventType | null) {
  const t = useTranslations("Events.form")
  const viewerId = useSession()?.user.id
  if (creator?.userId === viewerId) return officialType ? null : t("myself")
  // An erased creator leaves the Event without an organiser.
  return values.organiserGroupId === "" ? (creator?.name ?? t("noOrganiserGroup")) : null
}

export function EventScreenSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2" aria-hidden="true">
          <Skeleton className="h-9 w-2/3 max-w-64" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-b pb-4" aria-hidden="true">
        <div className="flex gap-2">
          <Skeleton className="h-9 w-20 rounded-full" />
          <Skeleton className="h-9 w-16 rounded-full" />
        </div>
      </div>
      <FormSkeleton />
    </main>
  )
}
