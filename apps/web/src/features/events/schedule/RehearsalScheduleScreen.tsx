import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { ListToolbar } from "@/shared/layouts/ListToolbar"
import { PullToRefresh } from "@/shared/ui/PullToRefresh"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { buttonVariants } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Card } from "@/shared/ui/base/card"
import { newEventLink } from "../editor-links"
import { type ScheduleFilters as Filters, rehearsalScheduleQuery } from "../queries"
import { RehearsalGenerator } from "./RehearsalGenerator"
import { ScheduledRehearsals } from "./ScheduledRehearsals"
import { ScheduleFilters } from "./ScheduleFilters"

/** The Rehearsal schedule: the Series generator above the Choirs' Series Rehearsals. */
export function RehearsalScheduleScreen({ filters }: { filters: Filters }) {
  const { data: schedule, refetch } = useSuspenseQuery(rehearsalScheduleQuery(filters))
  const t = useTranslations("Events.schedule")
  const format = useFormatter()
  const groupLabel = useGroupLabel()

  const choirs = schedule.choirs
    .map(({ id, label }) => ({ id, name: groupLabel(label) }))
    .sort((a, b) => a.name.localeCompare(b.name, "sv"))
  const rehearsals = schedule.rehearsals.map((row) => ({
    ...row,
    choirName: row.choir ? groupLabel(row.choir) : t("list.severalChoirs"),
    when: format.dateTimeRange(row.startsAt, row.endsAt, { dateStyle: "full", timeStyle: "short" })
  }))

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* No key from the filters: it would remount the generator and lose a half-filled series. */}
      <PullToRefresh onRefresh={() => refetch({ cancelRefetch: false, throwOnError: true })}>
        <ListToolbar className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
            {schedule.canManageSeries || choirs.length > 0 ? (
              <Link {...newEventLink("Rehearsal")} className={buttonVariants({ variant: "outline", size: "sm" })}>
                {t("single")}
              </Link>
            ) : null}
          </div>
          {schedule.canManageSeries ? <p className="text-sm text-muted-foreground">{t("description")}</p> : null}
        </ListToolbar>
        {schedule.canManageSeries ? (
          <RehearsalGenerator choirs={choirs} locations={schedule.locations} today={schedule.today} />
        ) : null}
        <section className="flex flex-col gap-4" aria-labelledby="scheduled-rehearsals">
          <h2 id="scheduled-rehearsals" className="font-heading text-lg font-semibold">
            {t("list.heading")}
          </h2>
          <ScheduleFilters filters={filters} choirs={choirs} />
          <ScheduledRehearsals
            rehearsals={rehearsals}
            locations={schedule.locations}
            when={filters.when}
            canPublishDrafts={schedule.canManageSeries}
          />
        </section>
      </PullToRefresh>
    </main>
  )
}

export function RehearsalScheduleScreenSkeleton() {
  const t = useTranslations("Events.schedule")
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <ListToolbar className="gap-2">
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
      </ListToolbar>
      {/* The series generator is closed initially, and some schedulers never see it. */}
      <section className="flex flex-col gap-4" aria-hidden="true">
        <Skeleton className="h-6 w-48" />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="flex gap-1">
            <Skeleton className="h-8 w-24 rounded-full" />
            <Skeleton className="h-8 w-16 rounded-full" />
          </div>
          <div className="flex flex-1 flex-col gap-2 sm:max-w-xs">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-9 w-full rounded-2xl" />
          </div>
        </div>
        <Card className="gap-0 divide-y py-0">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <Skeleton className="h-4 w-40 max-w-full" />
                <div className="flex gap-2">
                  <Skeleton className="h-5 w-28" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <Skeleton className="h-4 w-36 max-w-full" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-9 w-full rounded-2xl sm:w-48" />
                <Skeleton className="h-8 w-16 rounded-full" />
                <Skeleton className="h-8 w-16 rounded-full" />
              </div>
            </div>
          ))}
        </Card>
      </section>
    </main>
  )
}
