import { GroupType } from "@csk-hub/shared/core/org-structure"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { DEFAULT_PARTICIPATION_MODE, type OfficialEventType } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { Card, CardContent, CardHeader } from "@/shared/ui/base/card"
import { Dialog } from "@/shared/ui/base/dialog"
import { IdentityChoiceContent } from "@/shared/ui/CreateAsDialog"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { eventEditorLink, eventListLink, newEventLink } from "../editor-links"
import { createEventMutation } from "../mutations"
import { type EventFormOptions, eventFormOptionsQuery } from "../queries"
import { EventForm } from "./EventForm"
import { defaultVisibility } from "./default-visibility"
import { EMPTY_EVENT_FORM } from "./form-input"
import { useOrganiserChoices } from "./organiser-choices"

/** A new Event's form. A Choir's own rehearsal is for that Choir. */
function startingValues(
  organiserGroupId: string,
  adminType: OfficialEventType | null,
  groups: EventFormOptions["groups"]
): EventFormValues {
  const type = adminType ?? "Meeting"
  const isChoir = groups.some(({ id, label }) => id === organiserGroupId && label.type === GroupType.Choir)
  const isForChoir = isChoir && (type === "Rehearsal" || type === "Rephelg")
  const target = { groupId: organiserGroupId, voiceCapability: "", pastGroupType: "", includesSitting: false } as const
  const audience = isForChoir ? { audienceAll: false, targets: [target] } : { audienceAll: true, targets: [] }

  return {
    ...EMPTY_EVENT_FORM,
    ...audience,
    type,
    organiserGroupId,
    participationMode: DEFAULT_PARTICIPATION_MODE[type],
    visibility: defaultVisibility({ type, ...audience }, groups)
  }
}

/** The page a new Event is written on; it opens the Event's own page once created. */
export function NewEventScreen({
  organiser,
  adminType = null
}: {
  organiser?: string
  /** The official type whose Admin page this is on, or null for an everyday Event. */
  adminType?: OfficialEventType | null
}) {
  const { data: options } = useSuspenseQuery(eventFormOptionsQuery)
  const t = useTranslations("Events")
  const navigate = useNavigate()
  const types = useTranslations("Events.types")
  const choices = useOrganiserChoices()(options, adminType)
  const chosen = choices.find(({ id }) => id === organiser) ?? (choices.length === 1 ? choices[0] : undefined)
  const title = adminType ? t("newPage.titleOf", { type: types(adminType) }) : t("newPage.title")

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{t("newPage.description")}</p>
      </div>
      {chosen ? (
        <EventForm
          key={chosen.id}
          mutation={createEventMutation}
          onSaved={(created) => void navigate(eventEditorLink(created.id, adminType))}
          initial={startingValues(chosen.id === "personal" ? "" : chosen.id, adminType, options.groups)}
          options={options}
          officialType={adminType}
          withoutGroup={adminType ? null : t("form.myself")}
          unsavedSlot={adminType ? `new.${adminType}.${chosen.id}` : `new.${chosen.id}`}
          submitLabel={t("newPage.submit")}
          cancel={eventListLink(adminType)}
        />
      ) : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) void navigate({ ...(adminType ? eventListLink(adminType) : { to: "/events" }), replace: true })
          }}
        >
          <IdentityChoiceContent
            title={t("newPage.organiseAs")}
            description={t("newPage.organiseAsDescription")}
            empty={t("newPage.noOrganisers")}
            choices={choices}
            onChoose={(id) => void navigate({ ...newEventLink(adminType, id), replace: true })}
          />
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
