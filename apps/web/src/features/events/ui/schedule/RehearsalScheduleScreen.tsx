import { useSuspenseQuery } from "@tanstack/react-query"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { type ScheduleFilters as Filters, rehearsalScheduleQuery } from "../../queries"
import { RehearsalGenerator } from "./RehearsalGenerator"
import { ScheduledRehearsals } from "./ScheduledRehearsals"
import { ScheduleFilters } from "./ScheduleFilters"

/** The Rehearsal schedule: the Series generator above the Choirs' Series Rehearsals. */
export function RehearsalScheduleScreen({ filters }: { filters: Filters }) {
  const { data: schedule } = useSuspenseQuery(rehearsalScheduleQuery(filters))
  const t = useTranslations("Events.schedule")
  const format = useFormatter()
  const groupLabel = useGroupLabel()

  const choirs = schedule.choirs
    .map(({ id, label }) => ({ id, name: groupLabel(label) }))
    .sort((a, b) => a.name.localeCompare(b.name, "sv"))
  const rehearsals = schedule.rehearsals.map((row) => ({
    ...row,
    choirName: groupLabel(row.choir),
    when: format.dateTimeRange(row.startsAt, row.endsAt, { dateStyle: "full", timeStyle: "short" })
  }))

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2">
        <PageBreadcrumb />
        <h1 className="font-heading text-2xl font-semibold">{t("title")}</h1>
        {schedule.canManageSeries ? <p className="text-sm text-muted-foreground">{t("description")}</p> : null}
      </div>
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
    </main>
  )
}

export function RehearsalScheduleScreenSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-64 w-full rounded-xl" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    </main>
  )
}
