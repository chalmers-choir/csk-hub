import { addDays, byPresentValue, stockholmDate, stockholmInstant } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { CalendarPlus, CalendarRange, ListChecks, MapPin } from "lucide-react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { Badge } from "@/shared/ui/base/badge"
import { buttonVariants } from "@/shared/ui/base/button"
import { Card } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import { type EventListFilters, type ManagedEvent, managedEventsQuery } from "../../queries"
import { StatusBadge } from "../StatusBadge"
import { EventFilters } from "./EventFilters"

/** The Events the viewer may manage, filtered by the address. Also the Admin pages' list. */
export function EventsScreen({ filters }: { filters: EventListFilters }) {
  const {
    data: { items, permissions }
  } = useSuspenseQuery(managedEventsQuery(filters))
  const t = useTranslations("Events")

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <EventsHeader permissions={permissions} />
      <EventFilters filters={filters} />
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t(filters.when === "past" ? "list.noPast" : "list.noUpcoming")}
        </p>
      ) : (
        <Card className="gap-0 divide-y py-0">
          {items.map((row) => (
            <EventRow key={row.id} row={row} />
          ))}
        </Card>
      )}
    </main>
  )
}

function EventsHeader({
  permissions
}: {
  permissions: { create: boolean; administer: boolean; scheduleRehearsals: boolean }
}) {
  const t = useTranslations("Events")
  return (
    <div className="flex flex-col gap-2">
      <PageBreadcrumb />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-semibold">{t("list.title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("list.description")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {permissions.scheduleRehearsals ? (
            <Link to="/events/manage/rehearsals" className={buttonVariants({ variant: "outline" })}>
              <CalendarRange aria-hidden="true" />
              {t("list.rehearsalSchedule")}
            </Link>
          ) : null}
          {permissions.administer ? (
            <Link to="/admin/events/locations" className={buttonVariants({ variant: "outline" })}>
              <MapPin aria-hidden="true" />
              {t("list.locations")}
            </Link>
          ) : null}
          {permissions.administer ? (
            <Link to="/admin/events/absence-reasons" className={buttonVariants({ variant: "outline" })}>
              <ListChecks aria-hidden="true" />
              {t("list.absenceReasons")}
            </Link>
          ) : null}
          {permissions.create ? (
            <Link to="/events/manage/new" className={buttonVariants()}>
              <CalendarPlus aria-hidden="true" />
              {t("list.new")}
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function EventRow({ row }: { row: ManagedEvent }) {
  const t = useTranslations("Events.list")
  const types = useTranslations("Events.types")
  const format = useFormatter()
  const groupLabel = useGroupLabel()
  const capabilityLabel = useVoiceCapabilityLabel()
  // An all-day Event ends at 00:00 after its last day, which is the day to show.
  const when = row.allDay
    ? format.dateTimeRange(row.startsAt, stockholmInstant(addDays(stockholmDate(row.endsAt), -1)) as Date, {
        dateStyle: "medium"
      })
    : format.dateTimeRange(row.startsAt, row.endsAt, { dateStyle: "medium", timeStyle: "short" })
  const audience =
    row.targets.length === 0
      ? t("everyoneInCsk")
      : row.targets
          .map(({ group, voiceFamily, voiceCapability }) => ({
            group: group ? groupLabel(group) : null,
            voiceFamily,
            voiceCapability
          }))
          .sort(
            (a, b) =>
              byPresentValue(a.group, b.group) ||
              byPresentValue(a.voiceFamily ?? a.voiceCapability, b.voiceFamily ?? b.voiceCapability)
          )
          .map(({ group, voiceFamily, voiceCapability }) => {
            if (voiceCapability) return capabilityLabel(voiceCapability, group)
            if (group && voiceFamily) return t("voiceInGroup", { voice: voiceFamily, group })
            if (voiceFamily) return t("voiceInCsk", { voice: voiceFamily })
            return group ?? ""
          })
          .join(", ")
  const cancelled = row.status === "Cancelled"

  return (
    <Link
      to="/events/manage/$eventId"
      params={{ eventId: row.id }}
      className="flex flex-col gap-1 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <time dateTime={row.startsAt.toISOString()}>{when}</time>
        {row.allDay ? <span>{t("allDay")}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("font-medium", cancelled && "text-muted-foreground line-through")}>{row.title}</span>
        <Badge variant="outline">{types(row.type)}</Badge>
        <StatusBadge status={row.status} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>{t("audience", { audience })}</span>
        {row.organiserGroup ? <span>{t("organisedBy", { group: groupLabel(row.organiserGroup) })}</span> : null}
      </div>
    </Link>
  )
}

export function EventsScreenSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-9 w-full max-w-xl" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    </main>
  )
}
