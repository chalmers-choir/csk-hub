import { GroupType } from "@csk-hub/shared/core/org-structure"
import { postTargetKey } from "@csk-hub/shared/features/posts/compose"
import type { AuthorizationActor, PostAudienceTarget, PostRelationships } from "./model"

/** Memberships effective on this operation's Stockholm calendar date. */
export function currentPostMemberships(actor: AuthorizationActor, relationships: PostRelationships) {
  const { today } = relationships
  return relationships.memberships.filter(
    (m) => m.userId === actor.userId && m.startDate <= today && (m.endDate === null || m.endDate > today)
  )
}

/** Current Memberships, Section assignments and Voice capabilities. */
export function matchesPostTarget(
  actor: AuthorizationActor,
  target: PostAudienceTarget,
  relationships: PostRelationships
): boolean {
  const current = currentPostMemberships(actor, relationships)
  if (target.groupId === null && target.voiceFamily === null && !target.voiceCapability) return false
  if (target.groupId !== null && !current.some((m) => m.groupId === target.groupId)) return false
  if (target.voiceCapability) return relationships.voiceCapabilities?.includes(target.voiceCapability) ?? false
  if (target.voiceFamily === null) return true
  const scope = relationships.groups.find((g) => g.id === target.groupId)
  return current.some((membership) => {
    const group = relationships.groups.find((g) => g.id === membership.groupId)
    return (
      group?.type === GroupType.Section &&
      membership.voice?.slice(0, 1) === target.voiceFamily &&
      (scope?.type === GroupType.Choir
        ? group.choirId === scope.id
        : scope?.type === GroupType.Section
          ? group.id === scope.id
          : true)
    )
  })
}

/** Order-independent. */
export function samePostTargets(left: readonly PostAudienceTarget[], right: readonly PostAudienceTarget[]): boolean {
  const keys = new Set(left.map(postTargetKey))
  return (
    left.length === right.length &&
    keys.size === left.length &&
    new Set(right.map(postTargetKey)).size === right.length &&
    right.every((target) => keys.has(postTargetKey(target)))
  )
}
