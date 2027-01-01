import { addDays } from "@csk-hub/shared/core/dates"
import type { ErasedPeriod } from "@csk-hub/shared/features/org-structure/model"
import { useTranslations } from "@/core/i18n/translations"
import { useShortDate } from "./dates"

/** Stands in for someone who held a place and has been erased. There is nobody to link to or correct. */
export function ErasedPerson({ period }: { period: ErasedPeriod }) {
  const t = useTranslations("OrgAdmin.positions")
  const date = useShortDate()
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <span className="text-muted-foreground italic">{t("erased")}</span>
      <span className="text-xs text-muted-foreground">
        {t("period", { start: date(period.startDate), end: date(addDays(period.endDate, -1)) })}
      </span>
    </span>
  )
}
