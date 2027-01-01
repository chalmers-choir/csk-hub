import { periodIncludes } from "@csk-hub/shared/core/dates"
import { matchesTarget } from "./audience-target"
import type { AuthorizationActor, PostAudienceTarget, PostRelationships } from "./model"

/** Memberships effective on this operation's Stockholm calendar date. */
export function currentPostMemberships(actor: AuthorizationActor, { memberships, today }: PostRelationships) {
  return memberships.filter((membership) => membership.userId === actor.userId && periodIncludes(membership, today))
}

/** Whether the actor's Memberships today put them in this Target. */
export function matchesPostTarget(
  actor: AuthorizationActor,
  target: PostAudienceTarget,
  relationships: PostRelationships
): boolean {
  if (target.groupId === null && target.voiceFamily === null && !target.voiceCapability) return false

  const findGroup = (id: string | null) => relationships.groups.find((group) => group.id === id)
  const memberships = currentPostMemberships(actor, relationships).map(({ groupId, voice }) => {
    const group = findGroup(groupId)
    return { groupId, voice, groupType: group?.type ?? null, choirId: group?.choirId ?? null }
  })

  return matchesTarget(
    { ...target, groupType: findGroup(target.groupId)?.type ?? null },
    memberships,
    relationships.voiceCapabilities
  )
}

/** Whether both name the same Targets, in any order. A list with duplicates never matches. */
export function samePostTargets(left: readonly PostAudienceTarget[], right: readonly PostAudienceTarget[]): boolean {
  const leftKeys = new Set(left.map(targetKey))
  const rightKeys = new Set(right.map(targetKey))
  const hasDuplicates = leftKeys.size !== left.length || rightKeys.size !== right.length

  return !hasDuplicates && leftKeys.size === rightKeys.size && leftKeys.isSubsetOf(rightKeys)
}

function targetKey({ groupId, voiceFamily, voiceCapability }: PostAudienceTarget): string {
  return JSON.stringify([groupId, voiceFamily, voiceCapability ?? null])
}
