import type { HistoryChoirPlacement, MemberHistory } from "@csk-hub/api-client"
import type { IsoDate } from "@csk-hub/shared/core/dates"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { useShortDate } from "../positions/SlotRow"
import { lastDayOf } from "./history-options"

type Appointment = MemberHistory["appointments"][number]

type Membership = MemberHistory["memberships"][number]

export type HistoryRecord =
  | { kind: "placement"; placement: HistoryChoirPlacement }
  | { kind: "appointment"; appointment: Appointment }
  | { kind: "membership"; membership: Membership }

export type Dated = { startDate: IsoDate; endDate: IsoDate | null }

export function Period({ startDate, endDate, className }: Dated & { className?: string }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const date = useShortDate()
  return (
    <span className={`text-muted-foreground ${className ?? ""}`}>
      {endDate
        ? t("range", { start: date(startDate), end: date(lastDayOf(endDate)) })
        : t("since", { start: date(startDate) })}
    </span>
  )
}

/** Current and planned records stand out; past ones show their kind, if they have one. */
export function Status({ startDate, endDate, today, otherwise }: Dated & { today: IsoDate; otherwise?: string }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  if (startDate > today) return <Badge variant="outline">{t("planned")}</Badge>
  if (endDate === null || endDate > today) {
    return (
      <Badge variant="outline" className="border-primary text-primary">
        {t("current")}
      </Badge>
    )
  }
  return otherwise ? <Badge variant="outline">{otherwise}</Badge> : null
}

export function Nothing({ children }: { children: ReactNode }) {
  return <p className="px-4 py-4 text-sm text-muted-foreground">{children}</p>
}
