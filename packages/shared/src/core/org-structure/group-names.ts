import type { VOICES } from "../../shared/enum-values"
import { GroupType } from "./identifiers"

export const EXPLICIT_GROUP_NAME_TYPES: readonly GroupType[] = [GroupType.Choir, GroupType.GigGroup, GroupType.Other]

export function hasExplicitGroupName(type: GroupType) {
  return EXPLICIT_GROUP_NAME_TYPES.includes(type)
}

/** A Section is named by its owning Choir and Section Voice, never a singer's division. */
export function sectionName(
  choirName: string | null | undefined,
  sectionVoice: (typeof VOICES)[number] | null | undefined
) {
  if (!choirName || !sectionVoice) throw new Error("A Section name requires its owning Choir and Section Voice.")
  return `${choirName}${sectionVoice}`
}

/** The name a Group is stored with or, for a Section, the one its Choir and Voice give it. */
export function groupName(
  group: { type: GroupType; name: string | null },
  section: { choirName: string | null; sectionVoice: (typeof VOICES)[number] | null }
) {
  return group.type === GroupType.Section ? sectionName(section.choirName, section.sectionVoice) : group.name
}
