import { stockholmToday } from "@csk-hub/shared/core/dates"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowRight } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { memberHistoryQuery } from "@/features/org-structure/queries"
import { useDuration, useMonthYear } from "./MemberCv"

/** When they joined CSK and for how long, as the way into their history. */
export function TimeInCsk({ memberId, ownProfileRoute = false }: { memberId: string; ownProfileRoute?: boolean }) {
  const { data: history } = useSuspenseQuery(memberHistoryQuery(memberId))
  const t = useTranslations("MemberProfiles")
  const duration = useDuration()
  const monthYear = useMonthYear()
  const today = stockholmToday()
  const ends = history.placements.map(({ endDate }) => endDate ?? today).sort()
  const first = history.joinedAt
  const singing = history.placements.some(({ endDate }) => endDate === null || endDate > today)
  return (
    <Link
      {...(ownProfileRoute
        ? { to: "/me/history" as const }
        : { to: "/members/$memberId/history" as const, params: { memberId } })}
      className="group flex items-center gap-5 rounded-3xl border bg-card px-6 py-4 transition-colors hover:border-primary focus-visible:border-primary focus-visible:outline-none"
    >
      <span className="flex-1">
        <span className="block text-xs text-muted-foreground">{t("inCskSince")}</span>
        <span className="block font-heading text-lg font-semibold">
          {history.placements.length && first <= (singing ? today : (ends.at(-1) ?? today))
            ? t("tenure", {
                date: monthYear(first),
                duration: duration(first, singing ? today : (ends.at(-1) ?? today))
              })
            : monthYear(first)}
        </span>
      </span>
      <span className="flex items-center gap-1 text-sm font-medium text-primary">
        {t("viewHistory")}
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </Link>
  )
}
