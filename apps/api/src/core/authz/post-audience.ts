import { postTargetKey } from "@csk-hub/shared/features/posts/compose"
import { expectedToRespond } from "@csk-hub/shared/features/user-management/association"
import { periodIncludes } from "@csk-hub/shared/core/dates"
import { matchesTarget } from "./audience-target"
import type { AuthorizationActor, PostAttributes, PostAudienceTarget, PostRelationships } from "./model"

/** Memberships effective on this operation's Stockholm calendar date. */
export function currentPostMemberships(actor: AuthorizationActor, { memberships, today }: PostRelationships) {
  return memberships.filter((membership) => membership.userId === actor.userId && periodIncludes(membership, today))
}

type AddressedPost = {
  post: Pick<PostAttributes, "audienceAll" | "includeFormer" | "aimAtActive">
  targets: readonly PostAudienceTarget[]
}

/**
 * Whether a Post with this address is for the actor, so that they are notified and it counts as unread. With Targets
 * it is for whoever matches one, and without for everyone who may read it.
 */
export function inPostAudience(
  actor: AuthorizationActor,
  { post, targets }: AddressedPost,
  relationships: PostRelationships
): boolean {
  if (post.aimAtActive && !expectedToRespond(relationships.associationStatus)) return false
  if (targets.length === 0) return isOpenToEveryone(post, relationships)
  return targets.some((target) => matchesPostTarget(actor, target, relationships))
}

/** Whether the address lets the actor read the Post, as opposed to reading it because they manage it. */
export function isPostOpenTo(
  actor: AuthorizationActor,
  address: AddressedPost,
  relationships: PostRelationships
): boolean {
  return (
    isOpenToEveryone(address.post, relationships) ||
    address.targets.some((target) => matchesPostTarget(actor, target, relationships))
  )
}

function isOpenToEveryone(
  { audienceAll, includeFormer }: AddressedPost["post"],
  { associationStatus }: PostRelationships
) {
  return audienceAll && (includeFormer || associationStatus !== "former")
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
  const leftKeys = new Set(left.map(postTargetKey))
  const rightKeys = new Set(right.map(postTargetKey))
  const hasDuplicates = leftKeys.size !== left.length || rightKeys.size !== right.length

  return !hasDuplicates && leftKeys.size === rightKeys.size && leftKeys.isSubsetOf(rightKeys)
}
