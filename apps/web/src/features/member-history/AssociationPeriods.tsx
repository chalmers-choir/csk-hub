import type { AssociationPeriod, MemberHistory } from "@csk-hub/api-client"
import { IdCard, Plus } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Nothing, Period } from "./RecordParts"

/** Each membership status in CSK and when, newest first. */
export function AssociationPeriods({
  history,
  onAdd,
  onOpen
}: {
  history: MemberHistory
  onAdd: () => void
  onOpen: (period: AssociationPeriod) => void
}) {
  const t = useTranslations("OrgAdmin.memberHistory")
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-heading font-semibold">
          <IdCard className="size-4 text-primary" aria-hidden="true" />
          {t("associationPeriods")}
        </h3>
        <Button type="button" size="xs" variant="ghost" onClick={onAdd}>
          <Plus aria-hidden="true" />
          {t("addAssociationPeriod")}
        </Button>
      </div>
      <Card size="sm" className="gap-0 py-0">
        <CardContent className="divide-y p-0">
          {history.associationPeriods.length === 0 ? <Nothing>{t("noAssociationPeriods")}</Nothing> : null}
          {history.associationPeriods.map((period) => (
            <button
              key={period.id}
              type="button"
              onClick={() => onOpen(period)}
              className="flex w-full cursor-pointer items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <AssociationStatusBadge status={period.status} />
              <Period startDate={period.startDate} endDate={period.endDate} className="text-sm" />
            </button>
          ))}
        </CardContent>
      </Card>
    </section>
  )
}
