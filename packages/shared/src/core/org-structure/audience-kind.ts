import { GroupType } from "./identifiers"

/** What an audience is a list of. It is always of one kind, or else everyone in CSK. */
export type AudienceKind = "choirs" | "sections" | "gigGroups" | "committees" | "capabilities"

type Target = { groupId: string | null; pastGroupType?: GroupType | null }

/** The Board, Föräldramötet and every other kind of Group go with the committees. */
export function audienceKindOfGroup(type: GroupType): Exclude<AudienceKind, "capabilities"> {
  if (type === GroupType.Choir) return "choirs"
  if (type === GroupType.Section) return "sections"
  if (type === GroupType.GigGroup) return "gigGroups"
  return "committees"
}

/** Whether the Targets can make up one audience. Past and sitting committees are one kind here. */
export function isOneAudienceKind(
  targets: readonly Target[],
  groups: readonly { id: string; type: GroupType }[]
): boolean {
  const kinds = targets.map(({ groupId, pastGroupType }): AudienceKind | undefined => {
    if (pastGroupType) return "committees"
    if (groupId === null) return "capabilities"
    const group = groups.find(({ id }) => id === groupId)
    return group && audienceKindOfGroup(group.type)
  })
  return new Set(kinds).size <= 1
}
