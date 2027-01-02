import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { byPresentValue } from "@csk-hub/shared/features/events/model"
import { UserRound, Users } from "lucide-react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { AudienceMembership } from "@/features/org-structure/audience-editor"
import { useActingGroupLabel, useTargetGroupLabel } from "@/features/org-structure/group-label"
import type { EventPage } from "../../queries"
import { Information } from "./Information"

export function EventPeople({ page }: { page: EventPage }) {
  const t = useTranslations("Events.calendar.page")
  const audience = useAudienceDescription(page)
  const groupLabel = useActingGroupLabel()
  const organiser = page.organiserGroup ? groupLabel(page.organiserGroup) : page.organiserName
  return (
    <section className="flex flex-col gap-3 px-1" aria-labelledby="event-people">
      <h2 id="event-people" className="font-heading text-lg font-semibold">
        {t("people")}
      </h2>
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <Information icon={Users}>
          <p className="text-xs font-medium text-muted-foreground">{t("audience")}</p>
          <p className="font-medium">{audience}</p>
          <AudienceMembership value={page.audienceMembership} />
        </Information>
        {organiser ? (
          <Information icon={page.organiserGroup ? Users : UserRound}>
            <p className="text-xs font-medium text-muted-foreground">{t("organiser")}</p>
            <p className="font-medium">{organiser}</p>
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
  const capabilityLabel = useVoiceCapabilityLabel()
  const format = useFormatter()
  const targetGroupLabel = useTargetGroupLabel()
  if (audienceAll) return t("everyoneInCsk")
  const words = targets
    .map((target) => (target.voiceCapability ? capabilityLabel(target.voiceCapability) : targetGroupLabel(target)))
    .sort(byPresentValue)
    .map((label) => label ?? "")
  return format.list(words)
}
