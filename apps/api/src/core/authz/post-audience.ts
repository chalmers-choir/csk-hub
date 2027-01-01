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
  post: Pick<PostAttributes, "visibility" | "audienceAll" | "includeFormer" | "audienceMembership">
  targets: readonly PostAudienceTarget[]
}

/**
 * Whether a Post with this address is for the actor, so that they are notified and it counts as unread. With Targets
 * it is for whoever matches one, and without for all of CSK, in the chosen membership statuses. Posts from before that
 * choice have none and keep their original rules.
 */
export function inPostAudience(
  actor: AuthorizationActor,
  { post, targets }: AddressedPost,
  relationships: PostRelationships
): boolean {
  const { audienceMembership } = post
  if (audienceMembership && !audienceMembership[audienceStatus(relationships.associationStatus)]) return false
  if (targets.length === 0) return audienceMembership ? post.audienceAll : isOpenToEveryone(post, relationships)
  return targets.some((target) => matchesPostTarget(actor, target, relationships))
}

/** Whether the address lets the actor read the Post, as opposed to reading it because they manage it. */
export function isPostOpenTo(
  actor: AuthorizationActor,
  address: AddressedPost,
  relationships: PostRelationships
): boolean {
  return (
    inPostAudience(actor, address, relationships) ||
    (address.targets.length > 0 && isOpenToEveryone(address.post, relationships)) ||
    extraReader(actor, address.post.visibility, relationships)
  )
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
  if (!visibility || !status || !visibility[status]) return false
  return visibility.csk || postReaderChoirs(actor, relationships).some((name) => visibility.choirs.includes(name))
}

function isOpenToEveryone(
  { audienceAll, includeFormer }: AddressedPost["post"],
  { associationStatus }: PostRelationships
) {
  return audienceAll && (includeFormer || associationStatus !== "former")
}

/** A Target that names nobody, as an unfinished one does. */
export function isEmptyTarget({ groupId, voiceFamily, voiceCapability, pastGroupType }: PostAudienceTarget) {
  return groupId === null && voiceFamily === null && !voiceCapability && !pastGroupType
}

/** Whether the actor's Memberships put them in this Target. */
export function matchesPostTarget(
  actor: AuthorizationActor,
  target: PostAudienceTarget,
  relationships: PostRelationships
): boolean {
  if (isEmptyTarget(target)) return false

  const findGroup = (id: string | null) => relationships.groups.find((group) => group.id === id)
  const memberships = targetedPostMemberships(actor, relationships).map(({ groupId, voice }) => {
    const group = findGroup(groupId)
    const isPast = group !== undefined && isInPastCommittee({ ...group, groupType: group.type }, relationships.today)
    return { groupId, voice, groupType: group?.type ?? null, choirId: group?.choirId ?? null, isPast }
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
