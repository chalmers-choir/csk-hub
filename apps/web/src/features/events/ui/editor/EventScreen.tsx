import { Link, useNavigate } from "@tanstack/react-router"
import { Eye } from "lucide-react"
import { useSuspenseQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { buttonVariants } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { updateEventMutation } from "../../mutations"
import { eventEditorQuery } from "../../queries"
import { StatusBadge } from "../StatusBadge"
import { EventForm } from "./EventForm"
import { EventLifecycle } from "./EventLifecycle"
import { FormSkeleton } from "./NewEventScreen"

/** An Event's management page: its lifecycle and the form. */
export function EventScreen({ eventId }: { eventId: string }) {
  const { data: editor } = useSuspenseQuery(eventEditorQuery(eventId))
  const t = useTranslations("Events")
  const navigate = useNavigate()

  const form = (
    <EventForm
      mutation={updateEventMutation(editor.id)}
      initial={editor.values}
      options={editor.options}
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
          <div className="min-w-0">
            <PageBreadcrumb current={editor.title} />
          </div>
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
        <h1 className="flex flex-wrap items-center gap-2 font-heading text-3xl font-semibold break-words">
          <span className={editor.status === "Cancelled" ? "line-through" : undefined}>{editor.title}</span>
          <StatusBadge status={editor.status} />
        </h1>
      </div>
      <EventLifecycle eventId={editor.id} title={editor.title} status={editor.status} impact={editor.impact} />
      {form}
    </main>
  )
}

export function EventScreenSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <div className="flex flex-col gap-2">
        <PageBreadcrumb current={<Skeleton className="h-4 w-32" />} />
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
