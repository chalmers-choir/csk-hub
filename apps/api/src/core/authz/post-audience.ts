import { GroupType } from "@csk-hub/shared/core/org-structure"
import { audienceStatus, VISIBILITY_CHOIRS } from "@csk-hub/shared/shared/visibility"
import { postTargetKey } from "@csk-hub/shared/features/posts/compose"
import { periodIncludes } from "@csk-hub/shared/core/dates"
import { countsTowardsTargets, isInPastCommittee, matchesTarget } from "./audience-target"
import type { AuthorizationActor, PostAttributes, PostAudienceTarget, PostRelationships } from "./model"

/** Memberships effective on this operation's Stockholm calendar date. */
export function currentPostMemberships(actor: AuthorizationActor, { memberships, today }: PostRelationships) {
  return memberships.filter((membership) => membership.userId === actor.userId && periodIncludes(membership, today))
}

/** Those Memberships, and the ones in earlier years' annual Groups, which still receive what is for that Group. */
export function targetedPostMemberships(actor: AuthorizationActor, { memberships, today }: PostRelationships) {
  return memberships.filter(
    (membership) => membership.userId === actor.userId && countsTowardsTargets(membership, today)
  )
}

type AddressedPost = {
  post: Pick<PostAttributes, "visibility" | "audienceAll" | "audienceMembership">
  targets: readonly PostAudienceTarget[]
}

/**
 * Whether a Post with this address is for the actor, so that they are notified and it counts as unread. With Targets
 * it is for whoever matches one, and without for all of CSK, in the chosen membership statuses.
 */
export function inPostAudience(
  actor: AuthorizationActor,
  { post, targets }: AddressedPost,
  relationships: PostRelationships
): boolean {
  if (!post.audienceMembership[audienceStatus(relationships.associationStatus)]) return false
  if (targets.length === 0) return post.audienceAll
  return targets.some((target) => matchesPostTarget(actor, target, relationships))
}

/** Whether the address lets the actor read the Post, as opposed to reading it because they manage it. */
export function isPostOpenTo(
  actor: AuthorizationActor,
  address: AddressedPost,
  relationships: PostRelationships
): boolean {
  return inPostAudience(actor, address, relationships) || extraReader(actor, address.post.visibility, relationships)
}

/** Only current Choir placements count. A committee affiliation alone is not a placement. */
export function postReaderChoirs(actor: AuthorizationActor, relationships: PostRelationships) {
  const ids = new Set(currentPostMemberships(actor, relationships).map((m) => m.groupId))
  return VISIBILITY_CHOIRS.filter((name) =>
    relationships.groups.some((g) => g.type === GroupType.Choir && g.active && ids.has(g.id) && g.name === name)
  )
}

function extraReader(
  actor: AuthorizationActor,
  visibility: PostAttributes["visibility"],
  relationships: PostRelationships
) {
  const status = relationships.associationStatus
  if (!status || !visibility[status]) return false
  return visibility.csk || postReaderChoirs(actor, relationships).some((name) => visibility.choirs.includes(name))
}

/** Whether the actor's Memberships put them in this Target. */
export function matchesPostTarget(
  actor: AuthorizationActor,
  target: PostAudienceTarget,
  relationships: PostRelationships
): boolean {
  const memberships = targetedPostMemberships(actor, relationships).map(({ groupId }) => {
    const group = relationships.groups.find(({ id }) => id === groupId)
    const isPast = group !== undefined && isInPastCommittee({ ...group, groupType: group.type }, relationships.today)
    return { groupId, groupType: group?.type ?? null, isPast }
  })

  return matchesTarget(target, memberships, relationships.voiceCapabilities)
}

/** Whether both name the same Targets, in any order. A list with duplicates never matches. */
export function samePostTargets(left: readonly PostAudienceTarget[], right: readonly PostAudienceTarget[]): boolean {
  const leftKeys = new Set(left.map(postTargetKey))
  const rightKeys = new Set(right.map(postTargetKey))
  const hasDuplicates = leftKeys.size !== left.length || rightKeys.size !== right.length

  return !hasDuplicates && leftKeys.size === rightKeys.size && leftKeys.isSubsetOf(rightKeys)
}
