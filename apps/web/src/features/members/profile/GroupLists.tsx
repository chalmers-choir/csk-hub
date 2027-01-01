import type { GroupLabel, MemberProfile } from "@csk-hub/api-client"
import { COMMITTEE_TYPES } from "@csk-hub/shared/core/org-structure"
import { Users } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { useGroupLabel } from "@/features/org-structure/group-label"

/** Committees the member sits on without a Position, as smaller banners under the Position banner. */
export function CommitteeBanners({ groups }: Pick<MemberProfile, "groups">) {
  const t = useTranslations("MemberProfiles")
  const groupLabel = useGroupLabel()
  const committees = groups.filter((group) => group.positions.length === 0 && isCommittee(group.label))
  if (committees.length === 0) return null
  return (
    <ul aria-label={t("committees")} className="grid gap-2 sm:grid-cols-2">
      {committees.map((committee) => (
        <li
          key={committee.groupId}
          className="flex items-center gap-3 rounded-3xl bg-primary/8 px-5 py-3 ring-1 ring-primary/20"
        >
          <Users className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-xs font-medium tracking-widest text-muted-foreground uppercase">
              {t("committee")}
            </span>
            <span className="block font-heading font-semibold">{groupLabel(committee.label)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Groups that are neither committees nor gig groups, and held without a Position; the rest show above. */
export function OtherGroups({ groups }: Pick<MemberProfile, "groups">) {
  const t = useTranslations("MemberProfiles")
  const groupLabel = useGroupLabel()
  const others = groups.filter(
    (group) => group.positions.length === 0 && group.label.type !== "gig-group" && !isCommittee(group.label)
  )
  if (others.length === 0) return null
  return (
    <section aria-labelledby="groups-title">
      <h2 id="groups-title" className="mb-3 font-heading text-lg font-semibold">
        {t("groups")}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {others.map((group) => (
          <li key={group.groupId} className="rounded-full border px-3 py-1 text-sm">
            {groupLabel(group.label)}
          </li>
        ))}
      </ul>
    </section>
  )
}

function isCommittee(label: GroupLabel) {
  return (COMMITTEE_TYPES as readonly string[]).includes(label.type)
}
