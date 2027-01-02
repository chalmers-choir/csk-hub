import { eventPolicies } from "./event-policies"
import type { AuthorizationActor, AuthorizationPolicies, Discussion, PermissionContext } from "./model"
import { postPolicies } from "./post-policies"

export const commentPolicies = {
  "discussion.access": canTakePart,
  "comment.edit": canEditComment,
  "comment.delete": canDeleteComment
} satisfies Pick<AuthorizationPolicies, "discussion.access" | "comment.edit" | "comment.delete">

/** Whoever can see a published Post, or an Event that is not a Draft, reads its discussion, comments and reacts. */
function canTakePart(actor: AuthorizationActor, parent: Discussion): boolean {
  if ("post" in parent) return parent.post?.status === "Published" && postPolicies["post.read"](actor, parent)
  return !!parent.event && parent.event.status !== "Draft" && eventPolicies["event.view"](actor, parent)
}

function canEditComment(actor: AuthorizationActor, context: PermissionContext["comment.edit"]): boolean {
  return canTakePart(actor, context.parent) && isAuthor(actor, context)
}

function canDeleteComment(actor: AuthorizationActor, context: PermissionContext["comment.delete"]): boolean {
  const { parent, comment } = context
  if (!comment || !canTakePart(actor, parent)) return false
  return isAuthor(actor, context) || actor.isAdmin || managesGroupDiscussion(actor, parent)
}

function isAuthor(actor: AuthorizationActor, { comment }: PermissionContext["comment.edit"]): boolean {
  return comment?.authorId === actor.userId
}

/** Personal ownership confers no moderation authority over other readers. */
function managesGroupDiscussion(actor: AuthorizationActor, parent: Discussion): boolean {
  return "post" in parent
    ? parent.post !== null && parent.post.publisherGroupId !== null && postPolicies["post.update"](actor, parent)
    : parent.event !== null && parent.event.organiserGroupId !== null && eventPolicies["event.manage"](actor, parent)
}
