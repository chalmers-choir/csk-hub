import { DEFAULT_PARTICIPATION_MODE, EVENT_TYPES, type EventType } from "@csk-hub/shared/features/events/model"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { useSuspenseQuery } from "@tanstack/react-query"
import { linkOptions, useNavigate } from "@tanstack/react-router"
import { useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { createEventMutation } from "../../mutations"
import { eventFormOptionsQuery } from "../../queries"
import { EventForm } from "./EventForm"
import { EMPTY_EVENT_FORM } from "./form-input"

const FIRST_TYPE = EVENT_TYPES[0] as EventType

/** The page a new Event is written on; it opens the Event's own page once created. */
export function NewEventScreen({ organiser }: { organiser?: string }) {
  const { data: options } = useSuspenseQuery(eventFormOptionsQuery)
  const t = useTranslations("Events")
  const navigate = useNavigate()
  const groupLabel = useGroupLabel()
  const session = useSession()
  const choices = [
    ...(hasAdminRole(session?.user.role) ? [{ id: "unassigned", name: t("form.noOrganiserGroup") }] : []),
    ...options.groups
      .filter((group) => options.organiserGroupIds.includes(group.id))
      .map(({ id, label }) => ({ id, name: groupLabel(label) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  ]
  const chosen = choices.find(({ id }) => id === organiser) ?? (choices.length === 1 ? choices[0] : undefined)

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2">
        <PageBreadcrumb />
        <h1 className="font-heading text-3xl font-semibold">{t("newPage.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("newPage.description")}</p>
      </div>
      {chosen ? (
        <EventForm
          mutation={createEventMutation}
          onSaved={(created) => void navigate({ to: "/events/manage/$eventId", params: { eventId: created.id } })}
          initial={{
            ...EMPTY_EVENT_FORM,
            type: FIRST_TYPE,
            participationMode: DEFAULT_PARTICIPATION_MODE[FIRST_TYPE],
            organiserGroupId: chosen.id === "unassigned" ? "" : chosen.id
          }}
          options={options}
          unsavedSlot="new"
          submitLabel={t("newPage.submit")}
          cancel={linkOptions({ to: "/events/manage" })}
        />
      ) : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) void navigate({ to: "/events", replace: true })
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("newPage.organiseAs")}</DialogTitle>
              <DialogDescription>{t("newPage.organiseAsDescription")}</DialogDescription>
            </DialogHeader>
            <div className="flex max-h-[60dvh] flex-col gap-2 overflow-y-auto">
              {choices.map(({ id, name }) => (
                <Button
                  key={id}
                  variant="outline"
                  className="h-auto min-h-10 justify-start whitespace-normal text-left"
                  onClick={() => void navigate({ to: "/events/manage/new", search: { organiser: id }, replace: true })}
                >
                  {name}
                </Button>
              ))}
              {choices.length === 0 ? <p className="text-muted-foreground">{t("newPage.noOrganisers")}</p> : null}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </main>
  )
}

export function NewEventScreenSkeleton() {
  const t = useTranslations("Events")
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <div className="flex flex-col gap-2">
        <PageBreadcrumb />
        <h1 className="font-heading text-3xl font-semibold">{t("newPage.title")}</h1>
      </div>
      <FormSkeleton />
    </main>
  )
}

export function FormSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-72 w-full rounded-3xl" />
      <Skeleton className="h-40 w-full rounded-3xl" />
      <Skeleton className="h-16 w-full rounded-3xl" />
    </div>
  )
}
