import { VOICE_FAMILIES } from "@csk-hub/shared/features/voice/model"
import { and, eq, exists, inArray, isNotNull, isNull, or, sql } from "drizzle-orm"
import { AuthorizationDeniedError, type RequestAuthorization } from "@/core/authz"
import type { AuthorizationActor, PostAddress, PostRelationships } from "@/core/authz/model"
import { currentPostMemberships, matchesPostTarget } from "@/core/authz/post-audience"
import { canManagePostsOf } from "@/core/authz/post-policies"
import type { Database, Transaction } from "@/core/db"
import { post, postTarget } from "@/core/db/schema/posts"
import { getPostAuthorizationFacts, lockCurrentGroupAuthorizationFacts } from "@/features/org-structure"
import { listVoiceCapabilities } from "@/features/voice"

/**
 * For writes only: fresh identity and relationship/archive locks, acquired before any Post lock.
 * The Group ids come from the proposed address, when the write has one, so the locks cover what it will name.
 */
export async function getPostScope(database: Transaction, access: RequestAuthorization, address?: PostAddress) {
  const actor = access.requirePermission({ action: "app.access" })
  const groupIds = address
    ? [address.publisherGroupId, ...address.targets.map((target) => target.groupId)].filter((id) => id !== null)
    : []
  const relationships = await lockCurrentGroupAuthorizationFacts(database, {
    userId: actor.userId,
    selectedGroupIds: groupIds
  })
  return {
    actor,
    relationships: { ...relationships, voiceCapabilities: await listVoiceCapabilities(database, actor.userId) }
  }
}

/**
 * Runs Post work in a transaction with the actor's status and roles reloaded inside it, from a
 * session the caller has already validated: `withCurrentRequest` of `createAuthorization`.
 */
export type WithPostAccess = <T>(
  work: (access: RequestAuthorization, tx: Transaction) => Promise<T>,
  connection?: Database,
  options?: { readOnly?: boolean }
) => Promise<T>

/** What every protected Post read and command depends on. */
export type PostAccess = { database: Database; withAccess: WithPostAccess }

/** The access every Post read asks for: one committed state throughout, with no locks and no writes. */
export const POST_READ = { readOnly: true } as const

/**
 * For reads: the actor's current relationships with no User or Group locks, so a page load never
 * queues behind a membership change. Use inside `POST_READ` access; anything that saves must use
 * getPostScope.
 */
export async function getPostReadScope(database: Transaction, access: RequestAuthorization) {
  const actor = access.requirePermission({ action: "app.access" })
  const relationships = await getPostAuthorizationFacts(database, actor.userId)
  return {
    actor,
    relationships: { ...relationships, voiceCapabilities: await listVoiceCapabilities(database, actor.userId) }
  }
}

/** Answers a denied read with null, so a Post the reader may not see looks like one that doesn't exist. */
export function hiddenWhenDenied(error: unknown): null {
  if (error instanceof AuthorizationDeniedError) return null
  throw error
}

/** The Groups whose Posts the actor looks after, last year's committees included. */
export function managedPostGroupIds(actor: AuthorizationActor, relationships: PostRelationships) {
  return relationships.groups.filter((g) => canManagePostsOf(actor, g, relationships)).map((g) => g.id)
}

/** The actual audience, independently of authorship or management authority. */
export function publishedPostAudience(database: Database, actor: AuthorizationActor, relationships: PostRelationships) {
  const memberIds = currentPostMemberships(actor, relationships).map((m) => m.groupId)
  const voiceMatches = VOICE_FAMILIES.map((voiceFamily) => {
    const scopes = relationships.groups
      .filter((g) => matchesPostTarget(actor, { groupId: g.id, voiceFamily }, relationships))
      .map((g) => g.id)
    const cskWide = matchesPostTarget(actor, { groupId: null, voiceFamily }, relationships)
    return and(
      sql`${postTarget.voiceFamily}::voice = ${voiceFamily}::voice`,
      or(cskWide ? isNull(postTarget.groupId) : sql`false`, inArray(postTarget.groupId, scopes))
    )
  })
  return and(
    isNotNull(post.publishedAt),
    isNull(post.discardedAt),
    or(
      post.audienceAll,
      exists(
        database
          .select({ id: postTarget.postId })
          .from(postTarget)
          .where(
            and(
              eq(postTarget.postId, post.id),
              or(isNull(postTarget.groupId), inArray(postTarget.groupId, memberIds)),
              or(isNull(postTarget.voiceFamily), ...voiceMatches),
              or(
                isNull(postTarget.voiceCapability),
                inArray(sql`${postTarget.voiceCapability}::voice`, relationships.voiceCapabilities ?? [])
              )
            )
          )
      )
    )
  )
}

/** SQL equivalent of post.read for published content; authors and managers retain their access. */
export function publishedPostVisibility(
  database: Database,
  actor: AuthorizationActor,
  relationships: PostRelationships
) {
  return and(
    isNotNull(post.publishedAt),
    isNull(post.discardedAt),
    actor.isAdmin
      ? sql`true`
      : or(
          and(isNull(post.publisherGroupId), eq(post.authorId, actor.userId)),
          inArray(post.publisherGroupId, managedPostGroupIds(actor, relationships)),
          publishedPostAudience(database, actor, relationships)
        )
  )
}

/** Unpublished personal/private Drafts and shared Recalled Group Posts the actor can manage. */
export function editableUnpublishedVisibility(actor: AuthorizationActor, relationships: PostRelationships) {
  return and(
    isNull(post.publishedAt),
    isNull(post.discardedAt),
    or(
      and(eq(post.authorId, actor.userId), or(isNull(post.firstPublishedAt), isNull(post.publisherGroupId))),
      and(
        isNotNull(post.firstPublishedAt),
        isNotNull(post.publisherGroupId),
        actor.isAdmin ? sql`true` : inArray(post.publisherGroupId, managedPostGroupIds(actor, relationships))
      )
    )
  )
}
