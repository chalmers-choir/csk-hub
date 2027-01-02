import type { EventStatus } from "@csk-hub/shared/features/events/model"
import { useMutation } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Card } from "@/shared/ui/base/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/base/select"
import { toast } from "@/shared/ui/base/toast"
import { cn } from "@/shared/utils"
import {
  changeEventStatusMutation,
  deleteEventMutation,
  publishRehearsalDraftsMutation,
  setEventLocationMutation
} from "../mutations"
import { EventCommandDialog } from "../EventCommandDialog"
import { eventEditorLink } from "../editor-links"
import { useEventErrorMessage } from "../errors"
import { StatusBadge } from "../StatusBadge"

type Row = {
  id: string
  title: string
  status: EventStatus
  when: string
  startsAt: Date
  locationId: string | null
  locationText: string | null
  choirName: string
  seriesName: string | null
}
type Location = { id: string; name: string; active: boolean }

export function ScheduledRehearsals({
  rehearsals,
  locations,
  when,
  canPublishDrafts
}: {
  rehearsals: Row[]
  locations: Location[]
  when: "upcoming" | "past"
  canPublishDrafts: boolean
}) {
  const t = useTranslations("Events.schedule")
  const drafts = rehearsals.filter(({ status }) => status === "Draft")

  if (rehearsals.length === 0) {
    return <p className="text-sm text-muted-foreground">{t(when === "past" ? "list.noPast" : "list.noUpcoming")}</p>
  }

  return (
    <div className="flex flex-col gap-3">
      {canPublishDrafts && drafts.length > 0 ? (
        <div>
          <EventCommandDialog
            trigger={<Button type="button">{t("publish.button", { count: drafts.length })}</Button>}
            title={t("publish.title")}
            description={t("publish.explanation", { count: drafts.length })}
            defaultValues={{ eventIds: drafts.map(({ id }) => id) }}
            mutation={publishRehearsalDraftsMutation}
            submitLabel={t("publish.button", { count: drafts.length })}
            successMessage={t("publish.done")}
          />
        </div>
      ) : null}
      <Card className="gap-0 divide-y py-0">
        {rehearsals.map((row) => (
          <RehearsalRow key={row.id} row={row} locations={locations} />
        ))}
      </Card>
    </div>
  )
}

function RehearsalRow({ row, locations }: { row: Row; locations: Location[] }) {
  const t = useTranslations("Events.schedule.list")
  const lifecycle = useTranslations("Events.lifecycle")
  const errorMessage = useEventErrorMessage()
  const saveLocation = useMutation(setEventLocationMutation)
  const pending = saveLocation.isPending
  // The choice shows until the saved one arrives; a failed save falls back to the saved one.
  const locationId = pending ? saveLocation.variables.locationId : (row.locationId ?? "")
  // Archived Locations are offered only to the Rehearsal that already has one.
  const options = [
    { value: "", label: t("noLocation") },
    ...locations
      .filter(({ id, active }) => active || id === row.locationId)
      .map(({ id, name }) => ({ value: id, label: name }))
  ]
  const cancelled = row.status === "Cancelled"

  const changeLocation = (next: string) => {
    saveLocation.mutate(
      { eventId: row.id, locationId: next },
      {
        onSuccess: () => toast.add({ type: "success", title: t("locationSaved") }),
        onError: (error) => toast.add({ type: "error", title: errorMessage(error.kind) })
      }
    )
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <time dateTime={row.startsAt.toISOString()} className="text-sm text-muted-foreground">
          {row.when}
        </time>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("font-medium", cancelled && "text-muted-foreground line-through")}>{row.title}</span>
          <StatusBadge status={row.status} />
        </div>
        <span className="text-sm text-muted-foreground">
          {row.seriesName ? t("choirAndSeries", { choir: row.choirName, series: row.seriesName }) : row.choirName}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex w-full flex-col gap-1 sm:w-48">
          <Select items={options} value={locationId} onValueChange={(next) => changeLocation(next ?? "")}>
            <SelectTrigger aria-label={t("location", { title: row.title })} aria-busy={pending} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {row.locationText ? <span className="text-xs text-muted-foreground">{row.locationText}</span> : null}
        </div>
        <Link {...eventEditorLink(row.id, "Rehearsal")} className={buttonVariants({ variant: "outline", size: "sm" })}>
          {t("edit")}
        </Link>
        {row.status === "Published" ? (
          <EventCommandDialog
            trigger={
              <Button type="button" variant="ghost" size="sm">
                {lifecycle("cancel")}
              </Button>
            }
            title={lifecycle("cancelTitle", { title: row.title })}
            description={lifecycle("cancelExplanation")}
            defaultValues={{ eventId: row.id, status: "Cancelled" as const }}
            mutation={changeEventStatusMutation}
            submitLabel={lifecycle("cancel")}
            successMessage={lifecycle("cancelDone")}
            destructive
          />
        ) : null}
        {row.status === "Draft" ? (
          <EventCommandDialog
            trigger={
              <Button type="button" variant="ghost" size="sm" className="text-destructive">
                {lifecycle("delete")}
              </Button>
            }
            title={lifecycle("deleteTitle", { title: row.title })}
            description={
              <>
                <span className="block">{lifecycle("deleteExplanation")}</span>
                {/* A Draft takes no Responses or Registrations, so nothing is recorded for it. */}
                <span className="mt-2 block font-medium">{lifecycle("deleteNothingRecorded")}</span>
              </>
            }
            defaultValues={{ eventId: row.id }}
            mutation={deleteEventMutation}
            submitLabel={lifecycle("delete")}
            successMessage={lifecycle("deleteDone")}
            destructive
          />
        ) : null}
      </div>
    </div>
  )
}
