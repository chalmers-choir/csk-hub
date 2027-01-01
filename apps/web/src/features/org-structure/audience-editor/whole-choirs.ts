import { GroupType } from "@csk-hub/shared/core/org-structure"
import { VISIBILITY_CHOIRS } from "@csk-hub/shared/shared/visibility"

type Target = { groupId: string | null }
type Group = { id: string; type: GroupType; name: string | null }

/** The Choirs among the Targets. */
export function wholeChoirs(targets: readonly Target[], groups: readonly Group[]) {
  const names = groups
    .filter(({ id, type }) => type === GroupType.Choir && targets.some(({ groupId }) => groupId === id))
    .map(({ name }) => name)
  return VISIBILITY_CHOIRS.filter((choir) => names.includes(choir))
}
