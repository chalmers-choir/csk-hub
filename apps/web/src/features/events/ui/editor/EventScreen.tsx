import { useSuspenseQuery } from "@tanstack/react-query"
import { Suspense } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { updateEventMutation } from "../../mutations"
import { eventEditorQuery } from "../../queries"
import { EventRegistrations, EventRegistrationsSkeleton } from "../registrations/EventRegistrations"
import { EventResponses } from "../responses/EventResponses"
import { StatusBadge } from "../StatusBadge"
import { EventForm } from "./EventForm"
import { EventLifecycle } from "./EventLifecycle"
import { FormSkeleton } from "./NewEventScreen"

/**
 * An Event's management page: its lifecycle, its Responses for Admins, its Registrations for
 * everyone who manages it, and the form.
 */
export function EventScreen({ eventId }: { eventId: string }) {
  const { data: editor } = useSuspenseQuery(eventEditorQuery(eventId))
  const t = useTranslations("Events")

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2">
        <PageBreadcrumb current={editor.title} />
        <h1 className="flex flex-wrap items-center gap-2 font-heading text-2xl font-semibold">
          <span className={editor.status === "Cancelled" ? "line-through" : undefined}>{editor.title}</span>
          <StatusBadge status={editor.status} />
        </h1>
      </div>
      <EventLifecycle eventId={editor.id} title={editor.title} status={editor.status} impact={editor.impact} />
      {editor.responses ? <EventResponses view={editor.responses} /> : null}
      {editor.values.participationMode === "Registration" ? (
        <Suspense fallback={<EventRegistrationsSkeleton />}>
          <EventRegistrations eventId={editor.id} />
        </Suspense>
      ) : null}
      <EventForm
        mutation={updateEventMutation(editor.id)}
        initial={editor.values}
        options={editor.options}
        unsavedSlot={editor.id}
        submitLabel={t("editPage.submit")}
      />
    </main>
  )
}

export function EventScreenSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <div className="flex flex-col gap-2">
        <PageBreadcrumb current={<Skeleton className="h-4 w-32" />} />
        <Skeleton className="h-8 w-64" />
      </div>
      <Skeleton className="h-28 w-full rounded-xl" />
      <FormSkeleton />
    </main>
  )
}
