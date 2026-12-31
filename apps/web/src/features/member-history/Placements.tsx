import type { HistoryChoirPlacement, MemberHistory } from "@csk-hub/api-client"
import type { IsoDate } from "@csk-hub/shared/core/dates"
import { ChevronRight, Music2, Plus } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { useShortDate } from "@/features/org-structure"
import { Nothing, Period, Status } from "./RecordParts"

export function Placements({
  history,
  today,
  onAdd,
  onOpen
}: {
  history: MemberHistory
  today: IsoDate
  onAdd: () => void
  onOpen: (placement: HistoryChoirPlacement) => void
}) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const date = useShortDate()
  const placements = history.placements.toSorted((a, b) => b.startDate.localeCompare(a.startDate))
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-heading font-semibold">
          <Music2 className="size-4 text-primary" aria-hidden="true" />
          {t("choirs")}
        </h3>
        <Button type="button" size="xs" variant="ghost" onClick={onAdd}>
          <Plus aria-hidden="true" />
          {t("addChoirPlacement")}
        </Button>
      </div>
      <Card size="sm" className="gap-0 py-0">
        <CardContent className="divide-y p-0">
          {placements.length === 0 ? <Nothing>{t("noPlacements")}</Nothing> : null}
          {placements.map((placement) => (
            <button
              key={placement.membershipId}
              type="button"
              onClick={() => onOpen(placement)}
              className="flex w-full cursor-pointer items-start gap-4 px-4 py-4 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <span className="font-heading text-2xl font-semibold">
                {history.choirs.find(({ id }) => id === placement.choirId)?.name}
              </span>
              <span className="min-w-0 flex-1">
                <Period startDate={placement.startDate} endDate={placement.endDate} className="block text-sm" />
                <span className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
                  {placement.voices.length === 0 ? <span className="text-muted-foreground">{t("noVoice")}</span> : null}
                  {placement.voices.map(({ voice, startDate }, index) => (
                    <span key={startDate} className="flex items-center gap-1.5">
                      {index > 0 ? <ChevronRight className="size-3 text-muted-foreground" aria-hidden="true" /> : null}
                      <Badge variant="outline">{voice}</Badge>
                      {index > 0 ? (
                        <span className="text-xs text-muted-foreground">
                          {t("fromDate", { date: date(startDate) })}
                        </span>
                      ) : null}
                    </span>
                  ))}
                </span>
              </span>
              <Status startDate={placement.startDate} endDate={placement.endDate} today={today} />
            </button>
          ))}
        </CardContent>
      </Card>
    </section>
  )
}
