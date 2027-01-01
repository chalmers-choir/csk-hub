import { byPresentValue } from "@csk-hub/shared/features/events/model"
import { UserRound, Users } from "lucide-react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { useActingGroupLabel } from "@/features/org-structure/group-label"
import type { EventPage } from "../../queries"
import { Information } from "./Information"

export function EventPeople({ page }: { page: EventPage }) {
  const t = useTranslations("Events.calendar.page")
  const audience = useAudienceDescription(page)
  const groupLabel = useActingGroupLabel()
  return (
    <section className="flex flex-col gap-3 px-1" aria-labelledby="event-people">
      <h2 id="event-people" className="font-heading text-lg font-semibold">
        {t("people")}
      </h2>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <Information icon={Users}>
          <p className="text-xs font-medium text-muted-foreground">{t("audience")}</p>
          <p className="font-medium">{audience}</p>
          {page.audienceAll && page.targets.length > 0 ? (
            <p className="text-muted-foreground">{t("visibleToAll")}</p>
          ) : null}
        </Information>
        {page.organiserGroup ? (
          <Information icon={Users}>
            <p className="text-xs font-medium text-muted-foreground">{t("organiser")}</p>
            <p className="font-medium">{groupLabel(page.organiserGroup)}</p>
          </Information>
        ) : null}
        {page.leaderName ? (
          <Information icon={UserRound}>
            <p className="text-xs font-medium text-muted-foreground">{t("leader")}</p>
            <p className="font-medium">{page.leaderName}</p>
          </Information>
        ) : null}
        {page.responsibleName ? (
          <Information icon={UserRound}>
            <p className="text-xs font-medium text-muted-foreground">{t("responsible")}</p>
            <p className="font-medium">{page.responsibleName}</p>
          </Information>
        ) : null}
      </div>
    </section>
  )
}

/** The Targets in words, ordered by the reader's own labels. */
function useAudienceDescription({ audienceAll, targets }: EventPage) {
  const t = useTranslations("Events.calendar")
  const format = useFormatter()
  const groupLabel = useActingGroupLabel()
  if (audienceAll && targets.length === 0) return t("everyoneInCsk")
  const words = targets
    .map(({ group, voiceFamily }) => ({ group: group ? groupLabel(group) : null, voiceFamily }))
    .sort((a, b) => byPresentValue(a.group, b.group) || byPresentValue(a.voiceFamily, b.voiceFamily))
    .map(({ group, voiceFamily }) => {
      if (!voiceFamily) return group ?? ""
      const voices = t(`voiceFamilies.${voiceFamily}`)
      return group ? t("voiceInGroup", { voices, group }) : t("voiceInCsk", { voices })
    })
  return format.list(words)
}
