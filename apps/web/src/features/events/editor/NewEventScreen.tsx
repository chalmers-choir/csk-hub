import { DEFAULT_PARTICIPATION_MODE, EVENT_TYPES, type EventType } from "@csk-hub/shared/features/events/model"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { useSuspenseQuery } from "@tanstack/react-query"
import { linkOptions, useNavigate } from "@tanstack/react-router"
import { useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { useActingGroupLabel } from "@/features/org-structure/group-label"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardHeader } from "@/shared/ui/base/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { createEventMutation } from "../mutations"
import { eventFormOptionsQuery } from "../queries"
import { EventForm } from "./EventForm"
import { EMPTY_EVENT_FORM } from "./form-input"

const FIRST_TYPE = EVENT_TYPES[0] as EventType

/** The page a new Event is written on; it opens the Event's own page once created. */
export function NewEventScreen({ organiser }: { organiser?: string }) {
  const { data: options } = useSuspenseQuery(eventFormOptionsQuery)
  const t = useTranslations("Events")
  const navigate = useNavigate()
  const groupLabel = useActingGroupLabel()
  const session = useSession()
  const isOnlyForConcerts = (id: string) => options.concertOrganiserGroupIds.includes(id)
  const choices = [
    ...(hasAdminRole(session?.user.role) ? [{ id: "unassigned", name: t("form.noOrganiserGroup") }] : []),
    ...options.groups
      .filter(({ id }) => options.organiserGroupIds.includes(id) || isOnlyForConcerts(id))
      .map(({ id, label }) => {
        const name = groupLabel(label)
        return { id, name: isOnlyForConcerts(id) ? t("newPage.concertsOnly", { name }) : name }
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  ]
  const chosen = choices.find(({ id }) => id === organiser) ?? (choices.length === 1 ? choices[0] : undefined)
  const firstType = chosen && isOnlyForConcerts(chosen.id) ? "Concert" : FIRST_TYPE

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-semibold">{t("newPage.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("newPage.description")}</p>
      </div>
      {chosen ? (
        <EventForm
          mutation={createEventMutation}
          onSaved={(created) => void navigate({ to: "/events/manage/$eventId", params: { eventId: created.id } })}
          initial={{
            ...EMPTY_EVENT_FORM,
            type: firstType,
            participationMode: DEFAULT_PARTICIPATION_MODE[firstType],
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
        <h1 className="font-heading text-3xl font-semibold">{t("newPage.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("newPage.description")}</p>
      </div>
      <FormSkeleton creating />
    </main>
  )
}

export function FormSkeleton({ creating = false }: { creating?: boolean }) {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      <Card size="sm">
        <CardHeader>
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-4 w-48 max-w-full" />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <FieldSkeleton />
            <FieldSkeleton />
          </div>
          <div className="flex flex-col gap-3 border-t pt-4">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-28" />
            <div className="grid gap-4 sm:grid-cols-2">
              <FieldSkeleton />
              <FieldSkeleton />
            </div>
          </div>
          <div className="flex flex-col gap-3 border-t pt-4">
            <Skeleton className="h-5 w-24" />
            <FieldSkeleton />
            <FieldSkeleton />
          </div>
          <div className="flex flex-col gap-2 border-t pt-4">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-28 w-full" />
          </div>
        </CardContent>
      </Card>
      <Card size="sm">
        <CardHeader>
          <Skeleton className="h-5 w-48 max-w-full" />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FieldSkeleton />
          <div className="border-t pt-4">
            <FieldSkeleton />
          </div>
        </CardContent>
      </Card>
      <div className="flex items-center gap-3 rounded-3xl border bg-card px-4 py-3">
        <Skeleton className="size-5 shrink-0" />
        <div className="flex flex-1 flex-col gap-1">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>
        <Skeleton className="size-4 shrink-0" />
      </div>
      <div className="flex justify-end gap-3 border-t pt-4">
        <Skeleton className="h-9 w-28 rounded-full" />
        {creating ? <Skeleton className="h-9 w-16 rounded-full" /> : null}
      </div>
    </div>
  )
}

function FieldSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-4 w-24 max-w-full" />
      <Skeleton className="h-9 w-full rounded-2xl" />
    </div>
  )
}
