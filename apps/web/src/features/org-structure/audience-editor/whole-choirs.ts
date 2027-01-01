import { GroupType } from "@csk-hub/shared/core/org-structure"
import { VISIBILITY_CHOIRS } from "@csk-hub/shared/shared/visibility"

type Target = { groupId: string | null; voiceFamily?: string | null; voiceCapability?: string | null }
type Group = { id: string; type: GroupType; name: string | null }

/** The Choirs that are targeted as a whole. A Target for some of a Choir's Voices leaves the others out. */
export function wholeChoirs(targets: readonly Target[], groups: readonly Group[]) {
  const wholeGroupIds = targets.filter((row) => !row.voiceFamily && !row.voiceCapability).map(({ groupId }) => groupId)
  const names = groups
    .filter(({ id, type }) => type === GroupType.Choir && wholeGroupIds.includes(id))
    .map(({ name }) => name)
  return VISIBILITY_CHOIRS.filter((choir) => names.includes(choir))
}
