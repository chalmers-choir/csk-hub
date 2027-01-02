import { isPrivateAudience } from "@csk-hub/shared/core/org-structure"
import { NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { and, eq, or, sql } from "drizzle-orm"
import type { PostAddress, PostAudienceTarget } from "@/core/authz/model"
import { samePostTargets } from "@/core/authz/post-audience"
import type { Database } from "@/core/db"
import { post, postTarget, postTargetColumns } from "@/core/db/schema/posts"
import { listGroupNames } from "@/features/org-structure"
import { queuePostEdit, queuePostPublication, queuePostRefresh } from "./refresh"
import { isPostId } from "./post-id"
import { type LocalizedPostContent, postVariants, readVariants, saveVariants, variantsChanged } from "./content"

/** Validated content with its publisher and audience, which never default to all of CSK. */
export type PostContent = LocalizedPostContent & PostAddress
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
  audienceAll: post.audienceAll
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
  const { targets, ...stored } = content
  const groupIds = targets.flatMap(({ groupId }) => (groupId ? [groupId] : []))
  const isPrivate = isPrivateAudience(targets, await listGroupNames(tx, groupIds))
  return isPrivate ? { ...stored, visibility: NOBODY_ELSE } : stored
}

/** Persistence only: callers authorize and lock organisational facts in the enclosing transaction. */
export async function createPost(
  database: Database,
  input: { authorId: string; content: PostContent; publish: boolean }
): Promise<SavedPost> {
  return database.transaction(async (tx) => {
    const { targets } = input.content
    const content = await storedContent(tx, input.content)
    const { title, body, translations, ...address } = content
    const text = { title, body, translations, originalLocale: content.originalLocale }
    // Unread Posts compare publication times with the database clock, so it stamps them too.
    const now = input.publish ? sql`now()` : null
    const [created] = await tx
      .insert(post)
      .values({
        ...address,
        authorId: input.authorId,
        status: input.publish ? "Published" : "Draft",
        publishedAt: now,
        firstPublishedAt: now
      })
      .returning(publicationColumns)
    if (!created) throw new Error("The post insert returned no row.")
    await saveVariants(tx, created.id, postVariants(text))
    await replaceTargets(tx, created.id, targets)
    if (input.publish) await queuePostPublication(tx, { post: created, targets }, { ...text, savedBy: input.authorId })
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
    const { title, body, translations, ...address } = content
    const text = { title, body, translations, originalLocale: content.originalLocale }
    const [previous] = input.draft ? [] : await findPublicationForUpdate(tx, input.postId)
    if (!input.draft && !previous) return null
    const oldTargets = await readTargets(tx, input.postId)
    const previousVariants = await readVariants(tx, input.postId)
    const nextVariants = postVariants(text)
    const contentChanged = variantsChanged(previousVariants, nextVariants)
    const audienceChanged = sql`(${!samePostTargets(oldTargets, targets)}
      or ${post.audienceMembership} is distinct from ${JSON.stringify(content.audienceMembership)}::jsonb
      or ${post.audienceAll} is distinct from ${content.audienceAll})`
    const changed = sql`(${contentChanged} or ${post.originalLocale} is distinct from ${content.originalLocale}
      or ${post.visibility} is distinct from ${JSON.stringify(content.visibility)}::jsonb
      or ${audienceChanged})`
    const edited = sql`${changed} and ${post.status} <> 'Draft'`
    const groupEdit = sql`${post.publisherGroupId} is not null and ${edited}`
    const state = input.draft
      ? or(and(eq(post.status, "Draft"), eq(post.authorId, input.actorId)), eq(post.status, "Recalled"))
      : eq(post.status, "Published")
    const [saved] = await tx
      .update(post)
      .set({
        ...address,
        // An audience change must not move an occupied pin slot to a different audience.
        pinnedAt: sql`case when ${audienceChanged} then null else ${post.pinnedAt} end`,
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
    await saveVariants(tx, saved.id, nextVariants, previousVariants)
    await replaceTargets(tx, saved.id, targets)
    const publication = { post: saved, targets }
    const savedText = { ...text, savedBy: input.actorId }
    if (previous)
      await queuePostEdit(
        tx,
        { post: previous, targets: oldTargets, variants: previousVariants },
        publication,
        savedText
      )
    // Both stamps come from one statement's now(), so they match only on first publication.
    else if (input.publish && saved.firstPublishedAt?.getTime() === saved.publishedAt?.getTime())
      await queuePostPublication(tx, publication, savedText)
    else if (input.publish) await queuePostRefresh(tx, publication)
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
