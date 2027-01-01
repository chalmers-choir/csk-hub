import type { IsoDate } from "@csk-hub/shared/core/dates"
import { organisationYearPeriod, yearLabel } from "@csk-hub/shared/core/org-structure"
import { yearPhase } from "@csk-hub/shared/features/org-structure/roster"
import { Link, type LinkOptions } from "@tanstack/react-router"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { buttonVariants } from "@/shared/ui/base/button"
import { cn } from "@/shared/utils"

/** Each year is its own address. Steps over years that nothing is recorded in. `years` is oldest first. */
export function YearStepper({
  year,
  years,
  today,
  link
}: {
  year: number
  years: number[]
  today: IsoDate
  /** The page of a year. */
  link: (year: number) => LinkOptions
}) {
  const t = useTranslations("OrgAdmin.year")
  const previous = years.findLast((other) => other < year)
  const next = years.find((other) => other > year)
  const step = (to: number | undefined, label: string, Icon: typeof ChevronLeftIcon) =>
    to !== undefined ? (
      <Link {...link(to)} aria-label={label} className={cn(buttonVariants({ variant: "outline", size: "icon" }))}>
        <Icon aria-hidden="true" />
      </Link>
    ) : (
      <span aria-hidden="true" className={cn(buttonVariants({ variant: "outline", size: "icon" }), "opacity-40")}>
        <Icon />
      </span>
    )
  return (
    <nav aria-label={t("label")} className="flex items-center gap-2">
      {step(previous, t("previous"), ChevronLeftIcon)}
      <span className="min-w-28 text-center text-sm font-medium tabular-nums" aria-live="polite">
        {t(yearPhase(year, today), { year: yearLabel(year) })}
      </span>
      {step(next, t("next"), ChevronRightIcon)}
    </nav>
  )
}

export function YearBanner({ year, today, setUp }: { year: number; today: IsoDate; setUp: boolean }) {
  const t = useTranslations("OrgAdmin.year")
  const format = useFormatter()
  const phase = yearPhase(year, today)
  if (phase === "ended")
    return <p className="rounded-2xl bg-muted px-4 py-3 text-sm">{t("finishedNotice", { year: yearLabel(year) })}</p>
  if (phase === "current") return null
  const start = new Date(`${organisationYearPeriod(year).startDate}T12:00:00Z`)
  return (
    <div className="rounded-2xl border border-primary/40 bg-primary/5 px-4 py-3 text-sm">
      <p>
        <strong>{t("startsOn", { year: yearLabel(year), date: format.dateTime(start, { dateStyle: "long" }) })}</strong>{" "}
        {t("plannedNotice")}
      </p>
      {setUp ? null : <p className="text-muted-foreground">{t("notSetUp")}</p>}
    </div>
  )
}
