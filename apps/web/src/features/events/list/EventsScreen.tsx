import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { byPresentValue } from "@csk-hub/shared/features/events/model"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { useActingGroupLabel } from "@/features/org-structure/group-label"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { choirColor } from "@/shared/ui/choir-colors"
import { cn } from "@/shared/utils"
import { useEventTime } from "../calendar/event-time"
import { EventCalendarList, EventCalendarListSkeleton } from "../calendar/EventCalendarList"
import { type EventListFilters, type ManagedEvent, managedEventsQuery } from "../queries"
import { StatusBadge } from "../StatusBadge"
import { EventFilters } from "./EventFilters"

/** The Events the viewer may manage, filtered by the address. */
export function EventsScreen({ filters }: { filters: EventListFilters }) {
  const {
    data: { items, permissions }
  } = useSuspenseQuery(managedEventsQuery(filters))
  const t = useTranslations("Events.list")

  return (
    <ContentPage>
      <EventsHeader canCreate={permissions.create} />
      <EventFilters filters={filters} canSeeAll={permissions.administer} />
      {items.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t(filters.when === "past" ? "noPast" : "noUpcoming")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <EventCalendarList animate events={items} renderEvent={(row) => <EventRow row={row} />} />
      )}
    </ContentPage>
  )
}

function EventsHeader({ canCreate, loading = false }: { canCreate: boolean; loading?: boolean }) {
  const t = useTranslations("Events.list")
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-2xl font-semibold">{t("mine")}</h1>
        {loading ? (
          <Skeleton className="size-8 rounded-full" aria-hidden="true" />
        ) : canCreate ? (
          <Link
            to="/events/manage/new"
            aria-label={t("new")}
            title={t("new")}
            className={buttonVariants({ size: "icon-sm" })}
          >
            <Plus aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </div>
  )
}

function EventRow({ row }: { row: ManagedEvent }) {
  const t = useTranslations("Events.list")
  const types = useTranslations("Events.types")
  const capabilityLabel = useVoiceCapabilityLabel()
  const groupLabel = useActingGroupLabel()
  const { time, until } = useEventTime(row)
  const audience =
    row.targets.length === 0
      ? t("everyoneInCsk")
      : row.targets
          .map(({ group, voiceFamily, voiceCapability }) => ({
            group: group ? groupLabel(group) : null,
            voiceFamily,
            voiceCapability
          }))
          .sort((a, b) => byPresentValue(a.group, b.group) || byPresentValue(a.voiceFamily, b.voiceFamily))
          .map(({ group, voiceFamily, voiceCapability }) => {
            if (voiceCapability) return capabilityLabel(voiceCapability, group)
            if (group && voiceFamily) return t("voiceInGroup", { voice: voiceFamily, group })
            if (voiceFamily) return t("voiceInCsk", { voice: voiceFamily })
            return group ?? ""
          })
          .join(", ")
  const cancelled = row.status === "Cancelled"
  const target = row.targets.length === 1 ? row.targets[0] : null
  const color =
    row.type === "Rehearsal" &&
    target?.group?.type === "choir" &&
    target.voiceFamily === null &&
    !target.voiceCapability
      ? choirColor(target.group.name)
      : undefined

  return (
    <Link
      to="/events/manage/$eventId"
      params={{ eventId: row.id }}
      className="flex min-w-0 items-center gap-2 border-s-2 border-transparent px-3 py-2.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none sm:px-4 sm:py-3"
      style={{ borderInlineStartColor: color }}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
          <span
            className={cn(
              "min-w-0 font-medium leading-snug break-words",
              cancelled && "text-muted-foreground line-through"
            )}
          >
            {row.title}
          </span>
        </div>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground sm:text-sm">
          <time dateTime={row.startsAt.toISOString()} className="font-medium text-foreground/80 tabular-nums">
            {time}
          </time>
          <span>{types(row.type)}</span>
          {until ? <span>{until}</span> : null}
        </div>
        <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>{t("audience", { audience })}</span>
          {row.organiserGroup ? <span>{t("organisedBy", { group: groupLabel(row.organiserGroup) })}</span> : null}
        </div>
      </div>
      <StatusBadge status={row.status} />
    </Link>
  )
}

export function EventsScreenSkeleton() {
  return (
    <ContentPage busy>
      <EventsHeader canCreate={false} loading />
      <div className="flex flex-wrap items-center justify-between gap-2" aria-hidden="true">
        <div className="flex gap-1">
          <Skeleton className="h-8 w-24 rounded-full" />
          <Skeleton className="h-8 w-16 rounded-full" />
        </div>
        <Skeleton className="size-8 rounded-full" />
      </div>
      <EventCalendarListSkeleton managed />
    </ContentPage>
  )
}
