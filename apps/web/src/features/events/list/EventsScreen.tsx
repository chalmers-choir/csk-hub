import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { byPresentValue, type OfficialEventType } from "@csk-hub/shared/features/events/model"
import { useSuspenseInfiniteQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { OFFICIAL_EVENT_PAGES } from "@/core/navigation/official-event-pages"
import { useActingGroupLabel, useTargetGroupLabel } from "@/features/org-structure/group-label"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { ListToolbar } from "@/shared/layouts/ListToolbar"
import { InfiniteListEnd } from "@/shared/ui/InfiniteListEnd"
import { PullToRefresh } from "@/shared/ui/PullToRefresh"
import { Empty, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { choirColor } from "@/shared/ui/choir-colors"
import { cn } from "@/shared/utils"
import { useEventTime } from "../calendar/event-time"
import { EventCalendarList, EventCalendarListSkeleton } from "../calendar/EventCalendarList"
import { useEventEditorLink } from "../editor-links"
import { NewEventButton } from "../editor/NewEventButton"
import { type EventListFilters, type ManagedEvent, managedEventsQuery } from "../queries"
import { StatusBadge } from "../StatusBadge"
import { EventFilters } from "./EventFilters"

/** The Events the viewer may manage, filtered by the address: their own, or an official type's on its Admin page. */
export function EventsScreen({
  filters,
  adminType = null
}: {
  filters: EventListFilters
  adminType?: OfficialEventType | null
}) {
  const { data, hasNextPage, fetchNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, refetch } =
    useSuspenseInfiniteQuery(managedEventsQuery(filters))
  const items = data.pages.flatMap((page) => page.items)
  const { permissions } = data.pages[0]
  const t = useTranslations("Events.list")
  const canCreate = adminType ? permissions.createOfficial.includes(adminType) : true

  return (
    <ContentPage>
      <PullToRefresh
        key={JSON.stringify(filters)}
        disabled={isFetchingNextPage}
        onRefresh={() => refetch({ cancelRefetch: false, throwOnError: true })}
      >
        <ListToolbar>
          <EventsHeader canCreate={canCreate} adminType={adminType} />
          <EventFilters filters={filters} fixedType={adminType !== null} />
        </ListToolbar>
        {items.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t(filters.when === "past" ? "noPast" : "noUpcoming")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <EventCalendarList animate events={items} renderEvent={(row) => <EventRow row={row} />} />
        )}
        <InfiniteListEnd
          key={JSON.stringify(filters)}
          hasNextPage={hasNextPage}
          isFetching={isFetching}
          isFetchingNextPage={isFetchingNextPage}
          isFetchNextPageError={isFetchNextPageError}
          fetchNextPage={fetchNextPage}
        />
      </PullToRefresh>
    </ContentPage>
  )
}

function EventsHeader({
  canCreate,
  adminType = null,
  loading = false
}: {
  canCreate: boolean
  adminType?: OfficialEventType | null
  loading?: boolean
}) {
  const t = useTranslations("Events.list")
  const routes = useTranslations("Navigation.routes")
  const title = adminType ? routes(OFFICIAL_EVENT_PAGES[adminType].label) : t("mine")
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-2xl font-semibold">{title}</h1>
        {loading ? (
          <Skeleton className="size-8 rounded-full" aria-hidden="true" />
        ) : canCreate ? (
          <NewEventButton adminType={adminType} />
        ) : null}
      </div>
    </div>
  )
}

function EventRow({ row }: { row: ManagedEvent }) {
  const t = useTranslations("Events.list")
  const types = useTranslations("Events.types")
  const capabilityLabel = useVoiceCapabilityLabel()
  const targetGroupLabel = useTargetGroupLabel()
  const groupLabel = useActingGroupLabel()
  const { time, until } = useEventTime(row)
  const editorLink = useEventEditorLink()
  const organiser = row.organiserGroup ? groupLabel(row.organiserGroup) : row.organiserName
  const audience = row.audienceAll
    ? t("everyoneInCsk")
    : row.targets
        .map((target) => target.voiceCapability ?? targetGroupLabel(target))
        .sort(byPresentValue)
        .join(", ")
  const audienceDescription =
    !row.audienceAll && row.targets.some((target) => target.voiceCapability)
      ? t("audience", {
          audience: row.targets
            .map((target) =>
              target.voiceCapability ? capabilityLabel(target.voiceCapability) : targetGroupLabel(target)
            )
            .sort(byPresentValue)
            .join(", ")
        })
      : undefined
  const cancelled = row.status === "Cancelled"
  const target = row.targets.length === 1 ? row.targets[0] : null
  const color = row.type === "Rehearsal" && target?.group?.type === "choir" ? choirColor(target.group.name) : undefined

  return (
    <Link
      {...editorLink(row)}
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
          {audienceDescription ? (
            <span title={audienceDescription}>
              <span aria-hidden="true">{t("audience", { audience })}</span>
              <span className="sr-only">{audienceDescription}</span>
            </span>
          ) : (
            <span>{t("audience", { audience })}</span>
          )}
          {organiser ? <span>{t("organisedBy", { group: organiser })}</span> : null}
        </div>
      </div>
      <StatusBadge status={row.status} />
    </Link>
  )
}

export function EventsScreenSkeleton({ adminType = null }: { adminType?: OfficialEventType | null } = {}) {
  return (
    <ContentPage busy>
      <ListToolbar>
        <EventsHeader canCreate={false} loading adminType={adminType} />
        <div className="flex flex-wrap items-center justify-between gap-2" aria-hidden="true">
          <div className="flex gap-1">
            <Skeleton className="h-8 w-24 rounded-full" />
            <Skeleton className="h-8 w-16 rounded-full" />
          </div>
          <Skeleton className="size-8 rounded-full" />
        </div>
      </ListToolbar>
      <EventCalendarListSkeleton managed />
    </ContentPage>
  )
}
