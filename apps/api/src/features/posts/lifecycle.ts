import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { isPrivateAudience } from "@csk-hub/shared/core/org-structure"
import { visibleToChoirs } from "@csk-hub/shared/shared/visibility"
import { and, eq, or, sql } from "drizzle-orm"
import type { PostAddress, PostAudienceTarget } from "@/core/authz/model"
import { samePostTargets } from "@/core/authz/post-audience"
import type { Database } from "@/core/db"
import { post, postTarget, postTargetColumns } from "@/core/db/schema/posts"
import { listGroupNames } from "@/features/org-structure"
import { queuePostPublication, queuePostRefresh } from "./refresh"
import { isPostId } from "./post-id"

/** Validated content with its publisher and audience, which never default to all of CSK. */
export type PostContent = { title: string; body: RichTextDocument } & PostAddress & {
    voiceCapabilityTargetsSupported?: boolean
  }
type SavedPost = { id: string }

const publicationColumns = {
  id: post.id,
  authorId: post.authorId,
  publisherGroupId: post.publisherGroupId,
  firstPublishedAt: post.firstPublishedAt,
  publishedAt: post.publishedAt,
  status: post.status,
  audienceMembership: post.audienceMembership,
  visibility: post.visibility,
  audienceAll: post.audienceAll,
  includeFormer: post.includeFormer
}

function findPublicationForUpdate(tx: Database, id: string) {
  return tx
    .select(publicationColumns)
    .from(post)
    .where(and(eq(post.id, id), eq(post.status, "Published")))
    .for("update")
}

function readTargets(tx: Database, id: string) {
  return tx
    .select({
      ...postTargetColumns
    })
    .from(postTarget)
    .where(eq(postTarget.postId, id))
}

async function replaceTargets(database: Database, postId: string, targets: PostAudienceTarget[]) {
  await database.delete(postTarget).where(eq(postTarget.postId, postId))
  if (targets.length) await database.insert(postTarget).values(targets.map((target) => ({ postId, ...target })))
}

/** A Post for a committee or for pateter is private: nobody outside its audience is added as a reader. */
async function storedContent(tx: Database, content: PostContent) {
  const { title, body, publisherGroupId, audienceMembership = null } = content
  const groupIds = content.targets.flatMap(({ groupId }) => (groupId ? [groupId] : []))
  const isPrivate = isPrivateAudience(content.targets, await listGroupNames(tx, groupIds))
  const visibility = content.visibility ?? null
  return {
    title,
    body,
    publisherGroupId,
    audienceMembership,
    audienceAll: content.audienceAll && !isPrivate,
    includeFormer: content.includeFormer && !isPrivate,
    visibility: isPrivate && visibility ? visibleToChoirs([]) : visibility
  }
}

/** Persistence only: callers authorize and lock organisational facts in the enclosing transaction. */
export async function createPost(
  database: Database,
  input: { authorId: string; content: PostContent; publish: boolean }
): Promise<SavedPost> {
  return database.transaction(async (tx) => {
    const { targets } = input.content
    const content = await storedContent(tx, input.content)
    const { title } = content
    // Unread Posts compare publication times with the database clock, so it stamps them too.
    const now = input.publish ? sql`now()` : null
    const [created] = await tx
      .insert(post)
      .values({
        ...content,
        authorId: input.authorId,
        status: input.publish ? "Published" : "Draft",
        publishedAt: now,
        firstPublishedAt: now
      })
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
    const { targets } = input.content
    const content = await storedContent(tx, input.content)
    const { title } = content
    const [previous] = input.draft ? [] : await findPublicationForUpdate(tx, input.postId)
    if (!input.draft && !previous) return null
    const oldTargets = await readTargets(tx, input.postId)
    const audienceChanged = !samePostTargets(oldTargets, targets)
    const changed = sql`(${post.title} is distinct from ${content.title} or ${post.body} is distinct from ${JSON.stringify(content.body)}::jsonb
      or ${post.audienceMembership} is distinct from ${content.audienceMembership ? JSON.stringify(content.audienceMembership) : null}::jsonb
      or ${post.visibility} is distinct from ${content.visibility ? JSON.stringify(content.visibility) : null}::jsonb
      or ${audienceChanged} or ${post.audienceAll} is distinct from ${content.audienceAll}
      or ${post.includeFormer} is distinct from ${content.includeFormer})`
    const edited = sql`${changed} and ${post.status} <> 'Draft'`
    const groupEdit = sql`${post.publisherGroupId} is not null and ${edited}`
    const state = input.draft
      ? or(and(eq(post.status, "Draft"), eq(post.authorId, input.actorId)), eq(post.status, "Recalled"))
      : eq(post.status, "Published")
    const [saved] = await tx
      .update(post)
      .set({
        ...content,
        // An audience change must not move an occupied pin slot to a different audience.
        pinnedAt: sql`case when ${audienceChanged} or ${post.audienceAll} is distinct from ${content.audienceAll} or ${post.includeFormer} is distinct from ${content.includeFormer} then null else ${post.pinnedAt} end`,
        editedAt: sql`case when ${edited} then now() else ${post.editedAt} end`,
        lastEditorId: sql`case when ${groupEdit} then ${input.actorId} else ${post.lastEditorId} end`,
        revision: sql`${post.revision} + 1`,
        ...(input.publish
          ? {
              status: "Published" as const,
              publishedAt: sql`now()`,
              firstPublishedAt: sql`coalesce(${post.firstPublishedAt}, now())`
            }
          : {})
      })
      .where(and(eq(post.id, input.postId), state))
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
        status: previous.publisherGroupId === null ? "Draft" : "Recalled",
        publishedAt: null,
        pinnedAt: null,
        editedAt: sql`case when ${post.publisherGroupId} is not null then ${post.editedAt} end`,
        revision: sql`${post.revision} + 1`
      })
      .where(eq(post.id, postId))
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
    .set({ status: "Discarded", discardedAt: new Date(), revision: sql`${post.revision} + 1` })
    .where(and(eq(post.id, input.postId), eq(post.status, "Draft"), eq(post.authorId, input.authorId)))
    .returning({ id: post.id })
  return discarded.length > 0
}
