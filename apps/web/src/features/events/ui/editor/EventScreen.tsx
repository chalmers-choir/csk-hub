import { Link } from "@tanstack/react-router"
import { Eye } from "lucide-react"
import { useSuspenseQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { buttonVariants } from "@/shared/ui/base/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/base/tabs"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { updateEventMutation } from "../../mutations"
import { eventEditorQuery } from "../../queries"
import { EventResponses } from "../responses/EventResponses"
import { StatusBadge } from "../StatusBadge"
import { EventForm } from "./EventForm"
import { EventLifecycle } from "./EventLifecycle"
import { FormSkeleton } from "./NewEventScreen"

/** An Event's management page: its lifecycle, its Responses for Admins, and the form. */
export function EventScreen({ eventId }: { eventId: string }) {
  const { data: editor } = useSuspenseQuery(eventEditorQuery(eventId))
  const t = useTranslations("Events")

  const form = (
    <EventForm
      mutation={updateEventMutation(editor.id)}
      initial={editor.values}
      options={editor.options}
      unsavedSlot={editor.id}
      submitLabel={t("editPage.submit")}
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
      {editor.responses ? (
        <Tabs defaultValue="edit" className="gap-4">
          <TabsList className="w-full sm:w-fit" aria-label={t("editPage.sections")}>
            <TabsTrigger value="edit">{t("editPage.details")}</TabsTrigger>
            <TabsTrigger value="responses">{t("responses.title")}</TabsTrigger>
          </TabsList>
          <TabsContent value="edit" keepMounted>
            {form}
          </TabsContent>
          <TabsContent value="responses">
            <EventResponses view={editor.responses} />
          </TabsContent>
        </Tabs>
      ) : (
        form
      )}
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
      <Skeleton className="h-16 w-full rounded-3xl" />
      <FormSkeleton />
    </main>
  )
}
