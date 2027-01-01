import { isCommittee } from "./catalogue"
import type { GroupType } from "./identifiers"

type Target = { groupId: string | null; pastGroupType?: GroupType | null }

/** Whether a Post or an Event is for a committee or for pateter. What is for them is never shown to anyone else. */
export function isPrivateAudience(
  targets: readonly Target[],
  groups: readonly { id: string; type: GroupType }[]
): boolean {
  return targets.some(({ groupId, pastGroupType }) => {
    if (pastGroupType) return true
    const group = groups.find(({ id }) => id === groupId)
    return group !== undefined && isCommittee(group.type)
  })
}
