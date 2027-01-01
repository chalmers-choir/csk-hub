import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm"
import type { PostAddress, PostAudienceTarget } from "@/core/authz/model"
import { samePostTargets } from "@/core/authz/post-audience"
import type { Database } from "@/core/db"
import { post, postTarget } from "@/core/db/schema/posts"
import { queuePostPublication, queuePostRefresh } from "./refresh"
import { isPostId } from "./post-id"

/** Validated content with its publisher and audience, which never default to all of CSK. */
export type PostContent = { title: string; body: RichTextDocument } & PostAddress
type SavedPost = { id: string }

const publicationColumns = {
  id: post.id,
  authorId: post.authorId,
  publisherGroupId: post.publisherGroupId,
  firstPublishedAt: post.firstPublishedAt,
  publishedAt: post.publishedAt,
  discardedAt: post.discardedAt,
  audienceAll: post.audienceAll,
  includeFormer: post.includeFormer
}

function findPublicationForUpdate(tx: Database, id: string) {
  return tx
    .select(publicationColumns)
    .from(post)
    .where(and(eq(post.id, id), isNotNull(post.publishedAt), isNull(post.discardedAt)))
    .for("update")
}

function readTargets(tx: Database, id: string) {
  return tx
    .select({ groupId: postTarget.groupId, voiceFamily: postTarget.voiceFamily })
    .from(postTarget)
    .where(eq(postTarget.postId, id))
}

async function replaceTargets(database: Database, postId: string, targets: PostAudienceTarget[]) {
  await database.delete(postTarget).where(eq(postTarget.postId, postId))
  if (targets.length) await database.insert(postTarget).values(targets.map((target) => ({ postId, ...target })))
}

/** Persistence only: callers authorize and lock organisational facts in the enclosing transaction. */
export async function createPost(
  database: Database,
  input: { authorId: string; content: PostContent; publish: boolean }
): Promise<SavedPost> {
  return database.transaction(async (tx) => {
    const { targets, title, body, publisherGroupId, audienceAll, includeFormer } = input.content
    const content = { title, body, publisherGroupId, audienceAll, includeFormer }
    // Unread Posts compare publication times with the database clock, so it stamps them too.
    const now = input.publish ? sql`now()` : null
    const [created] = await tx
      .insert(post)
      .values({ ...content, authorId: input.authorId, publishedAt: now, firstPublishedAt: now })
      .returning(publicationColumns)
    if (!created) throw new Error("The post insert returned no row.")
    await replaceTargets(tx, created.id, targets)
    if (input.publish)
      await queuePostPublication(tx, { post: created, targets }, { title, publisherId: input.authorId })
    return { id: created.id }
  })
}

async function saveContent(
  database: Database,
  input: { postId: string; actorId: string; content: PostContent; publish: boolean; draft: boolean }
): Promise<SavedPost | null> {
  if (!isPostId(input.postId)) return null
  return database.transaction(async (tx) => {
    const { targets, title, body, publisherGroupId, audienceAll, includeFormer } = input.content
    const content = { title, body, publisherGroupId, audienceAll, includeFormer }
    const [previous] = input.draft ? [] : await findPublicationForUpdate(tx, input.postId)
    if (!input.draft && !previous) return null
    const oldTargets = await readTargets(tx, input.postId)
    const audienceChanged = !samePostTargets(oldTargets, targets)
    const changed = sql`(${post.title} is distinct from ${content.title} or ${post.body} is distinct from ${JSON.stringify(content.body)}::jsonb
      or ${audienceChanged} or ${post.audienceAll} is distinct from ${content.audienceAll}
      or ${post.includeFormer} is distinct from ${content.includeFormer})`
    const edited = sql`${changed} and (${post.publishedAt} is not null or (${post.publisherGroupId} is not null and ${post.firstPublishedAt} is not null))`
    const groupEdit = sql`${post.publisherGroupId} is not null and ${edited}`
    const state = input.draft
      ? and(
          isNull(post.publishedAt),
          or(eq(post.authorId, input.actorId), and(isNotNull(post.firstPublishedAt), isNotNull(post.publisherGroupId)))
        )
      : isNotNull(post.publishedAt)
    const [saved] = await tx
      .update(post)
      .set({
        ...content,
        editedAt: sql`case when ${edited} then now() else ${post.editedAt} end`,
        lastEditorId: sql`case when ${groupEdit} then ${input.actorId} else ${post.lastEditorId} end`,
        lastEditorRecorded: sql`case when ${groupEdit} then true else ${post.lastEditorRecorded} end`,
        revision: sql`${post.revision} + 1`,
        ...(input.publish
          ? { publishedAt: sql`now()`, firstPublishedAt: sql`coalesce(${post.firstPublishedAt}, now())` }
          : {})
      })
      .where(and(eq(post.id, input.postId), isNull(post.discardedAt), state))
      .returning(publicationColumns)
    if (!saved) return null
    await replaceTargets(tx, saved.id, targets)
    if (previous) await queuePostRefresh(tx, { post: previous, targets: oldTargets }, { post: saved, targets })
    // Both stamps come from one statement's now(), so they match only on first publication.
    else if (input.publish && saved.firstPublishedAt?.getTime() === saved.publishedAt?.getTime())
      await queuePostPublication(tx, { post: saved, targets }, { title, publisherId: input.actorId })
    else if (input.publish) await queuePostRefresh(tx, { post: saved, targets })
    return { id: saved.id }
  })
}

/** Save an authorized private Draft or shared Recalled Group Post, optionally publishing it. */
export async function saveDraft(
  database: Database,
  input: { postId: string; authorId: string; content: PostContent; publish: boolean }
): Promise<SavedPost | null> {
  return saveContent(database, { ...input, actorId: input.authorId, draft: true })
}

/** Preserve original authorship and record the acting editor for meaningful Group Post edits. */
export async function editPublishedPost(
  database: Database,
  input: { postId: string; content: PostContent; actorId: string }
): Promise<SavedPost | null> {
  return saveContent(database, { ...input, draft: false, publish: false })
}

export async function unpublishPost(
  database: Database,
  postId: string
): Promise<{ authorId: string | null; publisherGroupId: string | null } | null> {
  if (!isPostId(postId)) return null
  return database.transaction(async (tx) => {
    const [previous] = await findPublicationForUpdate(tx, postId)
    if (!previous) return null
    const [recalled] = await tx
      .update(post)
      .set({
        publishedAt: null,
        firstPublishedAt: sql`coalesce(${post.firstPublishedAt}, ${post.publishedAt})`,
        editedAt: sql`case when ${post.publisherGroupId} is not null then ${post.editedAt} end`,
        revision: sql`${post.revision} + 1`
      })
      .where(and(eq(post.id, postId), isNotNull(post.publishedAt)))
      .returning({ authorId: post.authorId, publisherGroupId: post.publisherGroupId })
    if (recalled) await queuePostRefresh(tx, { post: previous, targets: await readTargets(tx, postId) })
    return recalled ?? null
  })
}

/** The row remains, hidden from application views. */
export async function discardDraft(database: Database, input: { postId: string; authorId: string }): Promise<boolean> {
  if (!isPostId(input.postId)) return false
  const discarded = await database
    .update(post)
    .set({ discardedAt: new Date(), revision: sql`${post.revision} + 1` })
    .where(
      and(
        eq(post.id, input.postId),
        isNull(post.publishedAt),
        isNull(post.discardedAt),
        eq(post.authorId, input.authorId),
        or(isNull(post.publisherGroupId), isNull(post.firstPublishedAt))
      )
    )
    .returning({ id: post.id })
  return discarded.length > 0
}
