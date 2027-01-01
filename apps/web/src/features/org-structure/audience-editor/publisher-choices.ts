import { GroupType } from "@csk-hub/shared/core/org-structure"
import { useTranslations } from "@/core/i18n/translations"

export function useGroupedChoices() {
  const t = useTranslations("Posts")
  const audience = useTranslations("Audience")
  return (groups: { type: GroupType; name: string; id: string }[]) => {
    const byCategory = Map.groupBy(groups, ({ type }) => publisherCategory(type))
    return publisherOrder.flatMap((category) =>
      (byCategory.get(category) ?? []).map(({ id, name }) => ({
        id,
        name,
        heading:
          category === "board"
            ? undefined
            : category === "choirs"
              ? audience("choirs")
              : t(`publisherGroups.${category}`)
      }))
    )
  }
}

const publisherOrder = ["board", "masteries", "committees", "sections", "gigGroups", "choirs", "other"] as const

function publisherCategory(type: GroupType): (typeof publisherOrder)[number] | undefined {
  switch (type) {
    case GroupType.Choir:
      return "choirs"
    case GroupType.ParentsMeeting:
      return undefined
    case GroupType.Board:
      return "board"
    case GroupType.GigCommittee:
    case GroupType.SocialCommittee:
    case GroupType.ConcertCommittee:
    case GroupType.WebTeam:
      return "masteries"
    case GroupType.Section:
      return "sections"
    case GroupType.GigGroup:
      return "gigGroups"
    case GroupType.Other:
      return "other"
    default:
      return "committees"
  }
}
