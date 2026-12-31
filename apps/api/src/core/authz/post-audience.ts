import { GroupType, periodIncludes } from "@csk-hub/shared/core/org-structure"
import type { AuthorizationActor, PostAudienceTarget, PostGroupAttributes, PostRelationships } from "./model"

/** Memberships effective on this operation's Stockholm calendar date. */
export function currentPostMemberships(actor: AuthorizationActor, { memberships, today }: PostRelationships) {
  return memberships.filter((membership) => membership.userId === actor.userId && periodIncludes(membership, today))
}

/** Current Section assignments, scoped like Event targets; self-reported capabilities play no part. */
export function matchesPostTarget(
  actor: AuthorizationActor,
  target: PostAudienceTarget,
  relationships: PostRelationships
): boolean {
  const { groupId, voiceFamily } = target
  if (groupId === null && voiceFamily === null) return false

  const memberships = currentPostMemberships(actor, relationships)
  const isInGroup = groupId === null || memberships.some((membership) => membership.groupId === groupId)
  if (!isInGroup) return false
  if (voiceFamily === null) return true

  const findGroup = (id: string | null) => relationships.groups.find((group) => group.id === id)
  const targetGroup = findGroup(groupId)

  return memberships.some((membership) => {
    const section = findGroup(membership.groupId)
    if (section?.type !== GroupType.Section) return false

    const singsVoiceFamily = membership.voice?.slice(0, 1) === voiceFamily
    return singsVoiceFamily && isSectionWithin(section, targetGroup)
  })
}

/** A Choir covers its own Sections, and a Section only itself. Any other Group takes singers from every Section. */
function isSectionWithin(section: PostGroupAttributes, targetGroup: PostGroupAttributes | undefined): boolean {
  if (targetGroup?.type === GroupType.Choir) return section.choirId === targetGroup.id
  if (targetGroup?.type === GroupType.Section) return section.id === targetGroup.id
  return true
}

/** Whether both name the same Targets, in any order. A list with duplicates never matches. */
export function samePostTargets(left: readonly PostAudienceTarget[], right: readonly PostAudienceTarget[]): boolean {
  const leftKeys = new Set(left.map(targetKey))
  const rightKeys = new Set(right.map(targetKey))
  const hasDuplicates = leftKeys.size !== left.length || rightKeys.size !== right.length

  return !hasDuplicates && leftKeys.size === rightKeys.size && leftKeys.isSubsetOf(rightKeys)
}

function targetKey({ groupId, voiceFamily }: PostAudienceTarget): string {
  return JSON.stringify([groupId, voiceFamily])
}
