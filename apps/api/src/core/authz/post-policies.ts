import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { anyActiveUser } from "./actors"
import { currentPositions } from "./current-positions"
import {
  canAddressAnyone,
  canAddressEveryYearOf,
  canAddressPateter,
  canManageWorkOf,
  canRepresentGroup,
  groupPolicies,
  isCurrentGroup
} from "./group-policies"
import type {
  AuthorizationActor,
  AuthorizationPolicies,
  PermissionContext,
  PostAttributes,
  PostAudienceTarget,
  PostGroupAttributes,
  PostRelationships
} from "./model"
import { currentPostMemberships, isEmptyTarget, isPostOpenTo, samePostTargets } from "./post-audience"

export const postPolicies = {
  "post.create": anyActiveUser,
  "post.read": canReadPost,
  "post.readAttribution": canReadPostAttribution,
  "post.update": canUpdatePost,
  "post.address": canAddressPost,
  "post.publish": canPublishPost,
  "post.unpublish": canUnpublishPost,
  "post.discard": canDiscardPost,
  "post.pin": canPinPost
} satisfies Pick<AuthorizationPolicies, `post.${string}` & keyof AuthorizationPolicies>

/** A published Post is for those its address lets read it and whoever manages it. Anything else is only for those who may edit it. */
function canReadPost(actor: AuthorizationActor, context: PermissionContext["post.read"]): boolean {
  const { post, relationships, targets = [] } = context
  if (!post) return false
  if (post.status !== "Published") return canUpdatePost(actor, context)

  const isOwnPersonalPost = post.publisherGroupId === null && post.authorId === actor.userId
  if (actor.isAdmin || isOwnPersonalPost || managesPublisher(actor, context)) return true

  return relationships !== undefined && isPostOpenTo(actor, { post, targets }, relationships)
}

/** Readers see that a Group published a Post; only those who manage that Group see who wrote it. */
function canReadPostAttribution(
  actor: AuthorizationActor,
  context: PermissionContext["post.readAttribution"]
): boolean {
  if (!canReadPost(actor, context)) return false
  return context.post?.publisherGroupId === null || managesPublisher(actor, context)
}

/**
 * A Draft belongs to its author alone, even for an Admin. A Group's Post that has been published follows
 * whoever represents the Group now.
 */
function canUpdatePost(actor: AuthorizationActor, context: PermissionContext["post.update"]): boolean {
  const { post } = context
  if (!post || post.status === "Discarded") return false

  const isAuthor = post.authorId === actor.userId
  if (post.status === "Draft") return isAuthor
  if (post.publisherGroupId !== null) return managesPublisher(actor, context)
  return isAuthor || actor.isAdmin
}

function canPublishPost(actor: AuthorizationActor, context: PermissionContext["post.publish"]): boolean {
  const { post, relationships } = context
  if (!post || post.status === "Published") return false
  if (!canUpdatePost(actor, context)) return false
  if (post.publisherGroupId === null) return true

  return canRepresentPostGroup(actor, findGroup(relationships, post.publisherGroupId), relationships)
}

function canUnpublishPost(actor: AuthorizationActor, context: PermissionContext["post.unpublish"]): boolean {
  return context.post?.status === "Published" && canUpdatePost(actor, context)
}

/** A pin occupies the CSK slot or one whole Choir's slot, never that of a part of a Choir or a mixed audience. */
export function postPinScope({
  post,
  relationships,
  targets = []
}: PermissionContext["post.pin"]): "csk" | string | null {
  if (post?.status !== "Published" || !reachesActiveMembers(post)) return null
  if (post.audienceAll && targets.length === 0) return "csk"
  if (targets.length !== 1) return null
  const target = targets[0]
  if (!target || target.voiceFamily || target.voiceCapability) return null
  const choir = findGroup(relationships, target.groupId)
  return choir?.type === GroupType.Choir ? choir.id : null
}

/** A Post from before the choice of membership statuses has none, and reaches every active member. */
function reachesActiveMembers({ audienceMembership }: PostAttributes): boolean {
  return !audienceMembership || audienceMembership.active
}

function canPinPost(actor: AuthorizationActor, context: PermissionContext["post.pin"]): boolean {
  const scope = postPinScope(context)
  const { relationships } = context
  if (!scope || !relationships) return false
  if (actor.isAdmin) return true
  if (scope === "csk") {
    return relationships.groups.some(
      (group) => group.type === GroupType.Board && canRepresentGroup(actor, group, relationships)
    )
  }
  return currentPositions(actor, relationships).some(
    ({ positionCode, group }) =>
      positionCode === PositionCode.Conductor && group.type === GroupType.Choir && group.id === scope
  )
}

/** A Group's Post that has been published can be recalled but never discarded. */
function canDiscardPost(actor: AuthorizationActor, context: PermissionContext["post.discard"]): boolean {
  return context.post?.status === "Draft" && canUpdatePost(actor, context)
}

/** Whether the actor may give the Post the proposed publisher and audience. */
function canAddressPost(actor: AuthorizationActor, context: PermissionContext["post.address"]): boolean {
  if (!context.relationships) return false
  if (context.post && !canUpdatePost(actor, context)) return false

  return canChoosePublisher(actor, context) && canChooseAudience(actor, context)
}

/** Whoever published a Post first stays its publisher. */
function canChoosePublisher(
  actor: AuthorizationActor,
  { post, proposed, relationships, publishing }: PermissionContext["post.address"]
): boolean {
  const isPublisherFixed = post !== null && post.firstPublishedAt !== null
  if (isPublisherFixed && post.publisherGroupId !== proposed.publisherGroupId) return false
  if (proposed.publisherGroupId === null) return true

  // The Post of an archived Group, or of last year's committee, can be edited and recalled but never published again.
  const isEditingPublishedPost = isPublisherFixed && !publishing
  if (isEditingPublishedPost) return true

  return canRepresentPostGroup(actor, findGroup(relationships, proposed.publisherGroupId), relationships)
}

/**
 * Everyone in CSK, Targets that the actor may address, or both: then everyone may read a Post that is for the
 * Targets. Only a Draft may leave the audience open.
 */
function canChooseAudience(actor: AuthorizationActor, context: PermissionContext["post.address"]): boolean {
  const { post, proposed, relationships, publishing } = context
  const hasTargets = proposed.targets.length > 0
  if (proposed.includeFormer && !proposed.audienceAll) return false

  const willBePublished = publishing || post?.status === "Published"
  const hasAudience = proposed.audienceAll || hasTargets
  if (willBePublished && !hasAudience) return false

  // Text edits stay possible for an author who has since left the audience.
  if (!publishing && keepsAddress(context)) return true

  const publisher = findGroup(relationships, proposed.publisherGroupId)
  return proposed.targets.every((target) => canAddressTarget(actor, target, publisher, relationships))
}

function keepsAddress({ post, targets = [], proposed }: PermissionContext["post.address"]): boolean {
  return (
    post !== null &&
    post.publisherGroupId === proposed.publisherGroupId &&
    post.audienceAll === proposed.audienceAll &&
    post.includeFormer === proposed.includeFormer &&
    post.audienceMembership?.active === proposed.audienceMembership?.active &&
    post.audienceMembership?.passive === proposed.audienceMembership?.passive &&
    post.audienceMembership?.former === proposed.audienceMembership?.former &&
    samePostTargets(targets, proposed.targets)
  )
}

/** Anyone may address a Voice family or capability across CSK. */
function canAddressTarget(
  actor: AuthorizationActor,
  target: PostAudienceTarget,
  publisher: PostGroupAttributes | undefined,
  relationships: PostRelationships | undefined
): boolean {
  if (target.pastGroupType) {
    return relationships !== undefined && canAddressEveryYearOf(actor, target.pastGroupType, relationships)
  }
  if (target.groupId === null) return !isEmptyTarget(target)

  const group = findGroup(relationships, target.groupId)
  if (!group || !relationships) return false
  return canAddressPostGroup(actor, group, publisher, relationships)
}

/** Current audience-selection authority. This never grants ordinary readership. */
export function canAddressPostGroup(
  actor: AuthorizationActor,
  target: PostGroupAttributes,
  publisher: PostGroupAttributes | null | undefined,
  relationships: PostRelationships
): boolean {
  if (canAddressPateter(actor, target, relationships)) return true
  if (!isCurrentGroup(target, relationships.today)) return false
  if (canAddressAnyone(actor, relationships)) return true
  if (canAddressEveryYearOf(actor, target.type, relationships)) return true

  const memberships = currentPostMemberships(actor, relationships)
  const isMemberOf = (groupId: string | null) => memberships.some((membership) => membership.groupId === groupId)
  if (isMemberOf(target.id)) return true
  if (target.type === GroupType.Section && isMemberOf(target.choirId)) return true

  if (!publisher || !canManagePostsOf(actor, publisher, relationships)) return false
  const isCskWidePublisher = publisher.choirId === null
  return isCskWidePublisher && target.type === GroupType.Choir
}

/** Whether the actor may publish as the Group. The publishing rules apply to Admins too. */
export function canRepresentPostGroup(
  actor: AuthorizationActor,
  group: PostGroupAttributes | null | undefined,
  relationships?: PostRelationships
): boolean {
  if (!group || !relationships) return false
  return groupPolicies["group.publishPost"](actor, { ...relationships, group })
}

/** Whether the actor looks after the Posts the Group has published, also when its year is over. */
export function canManagePostsOf(
  actor: AuthorizationActor,
  group: PostGroupAttributes,
  relationships: PostRelationships
): boolean {
  return group.type !== GroupType.Choir && canManageWorkOf(actor, group, relationships)
}

/** An Admin manages every Group's Posts, also when the Group is archived. */
function managesPublisher(actor: AuthorizationActor, { post, relationships }: PermissionContext["post.read"]): boolean {
  if (!post || post.publisherGroupId === null) return false
  if (actor.isAdmin) return true

  const publisher = findGroup(relationships, post.publisherGroupId)
  return Boolean(publisher && relationships && canManagePostsOf(actor, publisher, relationships))
}

function findGroup(relationships: PostRelationships | undefined, groupId: string | null) {
  return relationships?.groups.find((group) => group.id === groupId)
}
