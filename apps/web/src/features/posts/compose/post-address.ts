import type { PostComposeOptions as ApiComposeOptions, PostAudienceTarget } from "@csk-hub/api-client"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { useTranslations } from "@/core/i18n/translations"
import { useActingGroupLabel } from "@/features/org-structure/group-label"

/** Who a Post is from and to, as the form edits it. */
export type PostAddress = {
  publisherGroupId: string | null
  /** Everyone may read it. Without targets it is for everyone too. */
  audienceAll: boolean
  /** Only with `audienceAll`, which otherwise leaves out Former members. */
  includeFormer: boolean
  aimAtActive: boolean
  targets: PostAudienceTarget[]
}

export type ComposeGroup = { type: GroupType; id: string; active: boolean; name: string }

/** The compose options with every Group named in the reader's locale and sorted by that name. */
export type PostComposeOptions = {
  groups: ComposeGroup[]
  publishers: ComposeGroup[]
  /** For each publisher id (`""` for personal), the Groups it may address. */
  audiencesByPublisher: Record<string, string[]>
}

export function useComposeOptions() {
  const groupLabel = useActingGroupLabel()
  return (options: ApiComposeOptions): PostComposeOptions => {
    const groups = options.groups
      .map(({ id, active, label }) => ({ id, active, type: label.type, name: groupLabel(label) }))
      .sort((a, b) => a.name.localeCompare(b.name))
    return {
      groups,
      publishers: groups.filter((group) => options.publisherIds.includes(group.id)),
      audiencesByPublisher: options.audiencesByPublisher
    }
  }
}

export function usePublisherChoices() {
  const t = useTranslations("Posts")
  return ({ publishers }: PostComposeOptions) => {
    const byCategory = Map.groupBy(publishers, ({ type }) => publisherCategory(type))
    return [
      { id: "personal", name: t("personalPublisher"), heading: undefined },
      ...publisherOrder.flatMap((category) =>
        (byCategory.get(category) ?? []).map(({ id, name }) => ({
          id,
          name,
          heading: category === "board" ? undefined : t(`publisherGroups.${category}`)
        }))
      )
    ]
  }
}

const publisherOrder = ["board", "masteries", "committees", "sections", "gigGroups", "other"] as const

function publisherCategory(type: GroupType): (typeof publisherOrder)[number] | undefined {
  switch (type) {
    case GroupType.Choir:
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

/** What the address fields can choose from, and what the server said was wrong with the last attempt. */
export type AddressOptions = {
  options: PostComposeOptions
  /** A published Post keeps the publisher it was published as. */
  identityFixed: boolean
  targetErrors?: readonly number[]
  audienceInvalid?: boolean
}

export function isIncomplete(target: PostAudienceTarget | undefined) {
  return target !== undefined && target.groupId === null && target.voiceFamily === null && !target.voiceCapability
}

/**
 * A draft's publisher can stop being one the Member may represent. Keep it visible so the
 * Member sees the Group, and say it must change before the Post can be saved.
 */
export function lostPublisher(publisherGroupId: string | null, { options, identityFixed }: AddressOptions) {
  const mayPublish = publisherGroupId === null || options.publishers.some((group) => group.id === publisherGroupId)
  if (identityFixed || mayPublish) return undefined

  return { id: publisherGroupId, name: options.groups.find((group) => group.id === publisherGroupId)?.name ?? "" }
}
