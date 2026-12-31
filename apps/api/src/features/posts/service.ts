import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { and, desc, eq, inArray, isNull, type SQL, sql } from "drizzle-orm"
import { alias, type SelectedFields } from "drizzle-orm/pg-core"
import { z } from "zod"
import { AuthorizationDeniedError, type RequestAuthorization } from "@/core/authz"
import type { PostAttributes, PostAudienceTarget, PostRelationships } from "@/core/authz/model"
import { matchesPostTarget } from "@/core/authz/post-audience"
import { canAddressPostGroup, canRepresentPostGroup } from "@/core/authz/post-policies"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { post, postTarget } from "@/core/db/schema/posts"
import { type GroupLabelParts, getPostAuthorizationFacts, listGroupLabelParts } from "@/features/org-structure"
import {
  editableUnpublishedVisibility,
  getPostReadScope,
  POST_READ,
  type PostAccess,
  publishedPostAudience,
  publishedPostVisibility
} from "./access"
import { unreadBy } from "./unread/predicate"

export type NewsFeedEntry = {
  id: string
  title: string
  authorName: string | null
  authorImage: string | null
  showAuthor: boolean
  audienceAll: boolean
  /** Complete audience for Post managers; matching targets for other readers. */
  targets: { group: GroupLabelParts | null; voiceFamily: PostAudienceTarget["voiceFamily"] }[]
  publisher: GroupLabelParts | null
  lastEditorName: string | null
  lastEditorRecorded: boolean
  publishedAt: Date
  editedAt: Date | null
  body: RichTextDocument
}
export type PublishedPost = NewsFeedEntry & {
  /** Revision of this detail view, supplied only to readers who can edit or recall it. */
  manageRevision: number | null
  permissions: { update: boolean; unpublish: boolean }
}
export type DraftSummary = { id: string; title: string; savedAt: Date; recalled: boolean }
export type EditablePost = {
  id: string
  title: string
  body: RichTextDocument
  state: "draft" | "published"
  savedAt: Date
  publisherGroupId: string | null
  audienceAll: boolean
  targets: PostAudienceTarget[]
  revision: number
  identityFixed: boolean
  recalled: boolean
  canRepublish: boolean
  /** Only private Drafts can be discarded; a Recalled Group Post stays with its Group. */
  canDiscard: boolean
}
const postIdSchema = z.uuid()
export function isPostId(value: string): boolean {
  return postIdSchema.safeParse(value).success
}
const editor = alias(user, "post_editor")
const publishedPostColumns = {
  title: post.title,
  body: post.body,
  authorName: user.name,
  authorImage: user.image,
  authorBanned: user.banned,
  lastEditorName: editor.name,
  lastEditorRecorded: post.lastEditorRecorded,
  publishedAt: post.publishedAt,
  editedAt: post.editedAt,
  authorId: post.authorId,
  publisherGroupId: post.publisherGroupId,
  firstPublishedAt: post.firstPublishedAt,
  discardedAt: post.discardedAt,
  audienceAll: post.audienceAll
}

type PublishedRow = PostAttributes &
  Omit<NewsFeedEntry, "showAuthor" | "targets" | "publisher" | "publishedAt" | "body"> & {
    publishedAt: Date | null
    authorBanned: boolean | null
  }

/** Call in the same read-only transaction as the Post rows and relationship facts, so the targets agree with both. */
async function publishedReadModels<Row extends PublishedRow>(
  rows: Row[],
  database: Database,
  access: RequestAuthorization,
  relationships: PostRelationships
) {
  if (rows.length === 0) return []
  const targets = await database
    .select({ postId: postTarget.postId, groupId: postTarget.groupId, voiceFamily: postTarget.voiceFamily })
    .from(postTarget)
    .where(
      inArray(
        postTarget.postId,
        rows.map((row) => row.id)
      )
    )
    .orderBy(postTarget.id)
  const groupIds = [...rows.map((row) => row.publisherGroupId), ...targets.map((target) => target.groupId)]
  const labels = await listGroupLabelParts(database, [...new Set(groupIds.filter((id) => id !== null))])
  return rows.flatMap((row) => {
    if (!row.publishedAt) return []
    const audience = targets.filter((target) => target.postId === row.id)
    // The policy has the last word over the SQL filter that selected the row.
    const context = { post: row, relationships, targets: audience }
    if (!access.can({ action: "post.read", context })) return []
    const showAuthor = access.can({ action: "post.readAttribution", context })
    const showAllTargets = access.can({ action: "post.update", context })
    const showEditor = showAuthor && row.publisherGroupId !== null
    const {
      authorId: _authorId,
      authorBanned: _authorBanned,
      publisherGroupId: _publisherGroupId,
      firstPublishedAt: _firstPublishedAt,
      discardedAt: _discardedAt,
      ...visible
    } = row
    return [
      {
        ...visible,
        publishedAt: row.publishedAt,
        showAuthor,
        publisher: row.publisherGroupId ? (labels.get(row.publisherGroupId) ?? null) : null,
        authorName: showAuthor ? row.authorName : null,
        authorImage:
          showAuthor &&
          !row.publisherGroupId &&
          row.authorId &&
          !row.authorBanned &&
          avatarFileId(row.authorImage, row.authorId)
            ? row.authorImage
            : null,
        lastEditorName: showEditor ? row.lastEditorName : null,
        lastEditorRecorded: showEditor && row.lastEditorRecorded,
        targets: audience
          .filter(
            (target) =>
              showAllTargets || (access.actor !== null && matchesPostTarget(access.actor, target, relationships))
          )
          .map(({ groupId, voiceFamily }) => ({ group: groupId ? (labels.get(groupId) ?? null) : null, voiceFamily }))
      }
    ]
  })
}

function selectPublishedCandidates<Columns extends SelectedFields>(
  database: Database,
  columns: Columns,
  filter: SQL | undefined
) {
  return database
    .select({ id: post.id, ...columns })
    .from(post)
    .leftJoin(user, eq(post.authorId, user.id))
    .leftJoin(editor, eq(post.lastEditorId, editor.id))
    .where(filter)
}

export const NEWS_FEED_PAGE_SIZE = 20

/** Where a feed page starts: just after this Post in feed order. */
export type NewsFeedCursor = { publishedAt: string; id: string; unread: boolean; asOf: string }

const cursorSchema = z.tuple([
  z.iso.datetime({ precision: 6 }),
  z.uuid(),
  z.boolean(),
  z.iso.datetime({ precision: 6 })
])

/** Null when the value is not a cursor this module issued. */
export function decodeNewsFeedCursor(value: string): NewsFeedCursor | null {
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")))
    if (!parsed.success) return null
    const [publishedAt, id, unread, asOf] = parsed.data
    return { publishedAt, id, unread, asOf }
  } catch {
    return null
  }
}

function encodeNewsFeedCursor({ publishedAt, id, unread, asOf }: NewsFeedCursor) {
  return Buffer.from(JSON.stringify([publishedAt, id, unread, asOf])).toString("base64url")
}

/**
 * One page of the Posts this reader can see, unread first in the personal feed, then newest first
 * within each group, and no drafts; with `query`, only
 * those whose title or body match it. Visibility is filtered in SQL, before the limit, so Posts
 * the reader cannot see take up no room on a page.
 */
export async function listNewsFeed(
  { database, withAccess }: PostAccess,
  {
    query,
    after,
    limit = NEWS_FEED_PAGE_SIZE,
    scope = "personal"
  }: { query?: string; after?: NewsFeedCursor | null; limit?: number; scope?: "personal" | "all" } = {}
): Promise<{ entries: (NewsFeedEntry & { unread: boolean })[]; nextCursor: string | null }> {
  const filters: SQL[] = []
  if (query) {
    // The query is the reader's own words in web-search syntax, so it is bound, never spliced in.
    const terms = sql`websearch_to_tsquery('swedish', ${query})`
    // One vector for title and body, so a query's words may fall in either, and need no migration.
    // shortcut: this skips the `body_search` GIN index; fold the title into the generated column if the feed grows large.
    filters.push(sql`(to_tsvector('swedish', ${post.title}) || ${post.bodySearch}) @@ ${terms}`)
  }
  // Microseconds, not a JavaScript Date, so Posts published within one millisecond keep their order.
  const cursor = sql<string>`to_char(${post.publishedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
  return withAccess(
    async (access, tx) => {
      const { actor, relationships } = await getPostReadScope(tx, access)
      if (scope === "all") access.requirePermission({ action: "admin.access" })
      const reader = scope === "all" ? actor : { ...actor, isAdmin: false }
      // Freeze unread classification for the lifetime of a personal pagination chain. A read made
      // between pages cannot move a row across the cursor. Invalidating the feed starts fresh at page one.
      const instant = scope === "personal" && after ? sql`${after.asOf}::timestamptz` : sql`now()`
      const asOf = sql<string>`to_char(${instant} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
      const unread = sql<boolean>`coalesce(${and(publishedPostAudience(tx, actor, relationships), unreadBy(tx, actor.userId, instant))}, false)`
      if (after) {
        const chronological = sql`(${post.publishedAt}, ${post.id}) < (${after.publishedAt}::timestamptz, ${after.id}::uuid)`
        filters.push(
          scope === "all"
            ? chronological
            : sql`(${unread}, ${post.publishedAt}, ${post.id}) < (${after.unread}::boolean, ${after.publishedAt}::timestamptz, ${after.id}::uuid)`
        )
      }
      const rows = await selectPublishedCandidates(
        tx,
        { ...publishedPostColumns, cursor, unread, asOf },
        and(publishedPostVisibility(tx, reader, relationships), ...filters)
      )
        // The id breaks ties, so a Post never shows twice or goes missing across pages.
        .orderBy(...(scope === "personal" ? [desc(unread)] : []), desc(post.publishedAt), desc(post.id))
        // One row past the page tells whether there is more, without counting the table.
        .limit(limit + 1)
      const page = rows.slice(0, limit)
      const last = page.at(-1)
      const entries = await publishedReadModels(page, tx, access, relationships)
      return {
        entries: entries.map(({ cursor: _cursor, asOf: _asOf, ...entry }) => entry),
        nextCursor:
          rows.length > limit && last
            ? encodeNewsFeedCursor({ publishedAt: last.cursor, id: last.id, unread: last.unread, asOf: last.asOf })
            : null
      }
    },
    database,
    POST_READ
  )
}

/** The newest visible Posts for the home overview, without their bodies. */
export async function listLatestPosts(
  { database, withAccess }: PostAccess,
  count: number,
  unreadOnly = false
): Promise<Omit<NewsFeedEntry, "body" | "targets">[]> {
  return withAccess(
    async (access, tx) => {
      const { actor, relationships } = await getPostReadScope(tx, access)
      const { body: _body, ...columns } = publishedPostColumns
      const rows = await selectPublishedCandidates(
        tx,
        columns,
        unreadOnly
          ? and(publishedPostAudience(tx, actor, relationships), unreadBy(tx, actor.userId))
          : publishedPostVisibility(tx, { ...actor, isAdmin: false }, relationships)
      )
        .orderBy(desc(post.publishedAt), desc(post.id))
        .limit(count)
      const visible = await publishedReadModels(rows, tx, access, relationships)
      return visible.map(({ targets: _targets, ...row }) => row)
    },
    database,
    POST_READ
  )
}

/** Missing and forbidden resources are indistinguishable. */
export async function getPublishedPost(
  { database, withAccess }: PostAccess,
  postId: string
): Promise<PublishedPost | null> {
  if (!isPostId(postId)) return null
  try {
    return await withAccess(
      async (access, tx) => {
        const { actor, relationships } = await getPostReadScope(tx, access)
        const [row] = await selectPublishedCandidates(
          tx,
          { ...publishedPostColumns, revision: post.revision },
          and(eq(post.id, postId), publishedPostVisibility(tx, actor, relationships))
        )
        if (!row) return null
        const [visible] = await publishedReadModels([row], tx, access, relationships)
        if (!visible) return null
        const { revision, ...detail } = visible
        const context = { post: row, relationships }
        const permissions = {
          update: access.can({ action: "post.update", context }),
          unpublish: access.can({ action: "post.unpublish", context })
        }
        return {
          ...detail,
          manageRevision: permissions.update || permissions.unpublish ? revision : null,
          permissions
        }
      },
      database,
      POST_READ
    )
  } catch (error) {
    if (error instanceof AuthorizationDeniedError) return null
    throw error
  }
}

/** Private Drafts plus Recalled Group Posts currently managed by the actor. */
export async function listOwnDrafts({ database, withAccess }: PostAccess): Promise<DraftSummary[]> {
  return withAccess(
    async (access, tx) => {
      const { actor, relationships } = await getPostReadScope(tx, access)
      const rows = await tx
        .select({
          id: post.id,
          title: post.title,
          savedAt: post.updatedAt,
          firstPublishedAt: post.firstPublishedAt,
          publisherGroupId: post.publisherGroupId
        })
        .from(post)
        .where(editableUnpublishedVisibility(actor, relationships))
        .orderBy(desc(post.updatedAt))
      return rows.map(({ firstPublishedAt, publisherGroupId, ...row }) => ({
        ...row,
        recalled: firstPublishedAt !== null && publisherGroupId !== null
      }))
    },
    database,
    POST_READ
  )
}

/** Load complete trusted facts and establish editing authority from one committed state; saves recheck under lock. */
export async function getEditablePost(
  { database, withAccess }: PostAccess,
  postId: string
): Promise<EditablePost | null> {
  if (!isPostId(postId)) return null
  try {
    return await withAccess(
      async (access, tx) => {
        const { relationships } = await getPostReadScope(tx, access)
        const [row] = await tx
          .select()
          .from(post)
          .where(and(eq(post.id, postId), isNull(post.discardedAt)))
        access.requirePermission({ action: "post.update", context: { post: row ?? null, relationships } })
        if (!row) return null
        const targets = await tx
          .select({ groupId: postTarget.groupId, voiceFamily: postTarget.voiceFamily })
          .from(postTarget)
          .where(eq(postTarget.postId, postId))
        const recalled = row.firstPublishedAt !== null && row.publisherGroupId !== null && row.publishedAt === null
        const context = { post: row, relationships }
        return {
          id: row.id,
          title: row.title,
          body: row.body,
          savedAt: row.updatedAt,
          state: row.publishedAt ? "published" : "draft",
          publisherGroupId: row.publisherGroupId,
          audienceAll: row.audienceAll,
          targets,
          revision: row.revision,
          identityFixed: row.firstPublishedAt !== null || row.publishedAt !== null,
          recalled,
          canRepublish: recalled && access.can({ action: "post.publish", context }),
          canDiscard: row.publishedAt === null && !recalled && access.can({ action: "post.discard", context })
        }
      },
      database,
      POST_READ
    )
  } catch (error) {
    if (error instanceof AuthorizationDeniedError) return null
    throw error
  }
}

/**
 * Presentation options only: every write independently reloads and validates the selected facts.
 * Groups come unsorted, since a client sorts them by the name it gives them in its locale.
 */
export async function getPostComposeOptions(
  { database, withAccess }: PostAccess,
  { fixedPublisherId }: { fixedPublisherId?: string | null } = {}
) {
  return withAccess(
    async (access, tx) => {
      const actor = access.requirePermission({ action: "app.access" })
      const relationships = await getPostAuthorizationFacts(tx, actor.userId)
      const labels = await listGroupLabelParts(
        tx,
        relationships.groups.map(({ id }) => id)
      )
      const groups = relationships.groups.flatMap(({ id, active }) => {
        const label = labels.get(id)
        return label ? [{ id, active, label }] : []
      })
      const publishers = relationships.groups.filter((g) => canRepresentPostGroup(actor, g, relationships))
      const fixedPublisher = actor.isAdmin
        ? relationships.groups.find((g) => g.id === fixedPublisherId && !g.active)
        : undefined
      const audiencesByPublisher: Record<string, string[]> = {}
      for (const publisher of [null, ...publishers, ...(fixedPublisher ? [fixedPublisher] : [])]) {
        audiencesByPublisher[publisher?.id ?? ""] = relationships.groups
          .filter((target) => canAddressPostGroup(actor, target, publisher, relationships))
          .map((g) => g.id)
      }
      return { groups, publisherIds: publishers.map((p) => p.id), audiencesByPublisher }
    },
    database,
    POST_READ
  )
}
export type PostComposeOptions = Awaited<ReturnType<typeof getPostComposeOptions>>
