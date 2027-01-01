import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { and, eq, inArray, type SQL, sql } from "drizzle-orm"
import { alias, type SelectedFields } from "drizzle-orm/pg-core"
import type { RequestAuthorization } from "@/core/authz"
import type { PostAttributes, PostAudienceTarget, PostRelationships } from "@/core/authz/model"
import { matchesPostTarget } from "@/core/authz/post-audience"
import type { Database } from "@/core/db"
import { associationMembership, currentAssociationOf } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { post, postTarget, postTargetColumns } from "@/core/db/schema/posts"
import { type GroupLabelParts, listGroupLabelParts } from "@/features/org-structure"
import { getPostReadScope, hiddenWhenDenied, POST_READ, type PostAccess, publishedPostVisibility } from "./access"
import { isPostId } from "./post-id"

/* Published Posts as their readers see them: which targets, author and editor each reader gets. */

export type NewsFeedEntry = {
  id: string
  title: string
  authorName: string | null
  authorImage: string | null
  /** The author has since left CSK. */
  authorIsFormer: boolean
  showAuthor: boolean
  audienceMembership?: typeof post.$inferSelect.audienceMembership
  audienceAll: boolean
  /** The complete audience for Post managers, and for all when everyone may read it; else the matching targets. */
  targets: {
    group: GroupLabelParts | null
    voiceFamily: PostAudienceTarget["voiceFamily"]
    voiceCapability: NonNullable<PostAudienceTarget["voiceCapability"]> | null
    pastGroupType: NonNullable<PostAudienceTarget["pastGroupType"]> | null
    includesSitting: boolean
  }[]
  publisher: GroupLabelParts | null
  lastEditorName: string | null
  lastEditorRecorded: boolean
  publishedAt: Date
  pinnedAt: Date | null
  editedAt: Date | null
  body: RichTextDocument
}
export type PublishedPost = NewsFeedEntry & {
  /** Revision of this detail view, supplied only to readers who can edit or recall it. */
  manageRevision: number | null
  permissions: { update: boolean; unpublish: boolean; pin: boolean }
}

/** Missing and forbidden Posts are indistinguishable. */
export async function getPublishedPost(
  { database, withAccess }: PostAccess,
  postId: string
): Promise<PublishedPost | null> {
  if (!isPostId(postId)) return null

  return withAccess(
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
      const context = { post: row, relationships, targets: await listTargets(tx, [postId]) }
      const permissions = {
        update: access.can({ action: "post.update", context }),
        unpublish: access.can({ action: "post.unpublish", context }),
        pin: access.can({ action: "post.pin", context })
      }
      const mayManage = permissions.update || permissions.unpublish
      return { ...detail, manageRevision: mayManage ? revision : null, permissions }
    },
    database,
    POST_READ
  ).catch(hiddenWhenDenied)
}

const editor = alias(user, "post_editor")
export const publishedPostColumns = {
  title: post.title,
  body: post.body,
  authorName: user.name,
  authorImage: user.image,
  authorBanned: user.banned,
  authorIsFormer: sql<boolean>`${associationMembership.status} is not distinct from 'former'`,
  lastEditorName: editor.name,
  publishedAt: post.publishedAt,
  pinnedAt: post.pinnedAt,
  editedAt: post.editedAt,
  authorId: post.authorId,
  publisherGroupId: post.publisherGroupId,
  firstPublishedAt: post.firstPublishedAt,
  status: post.status,
  audienceMembership: post.audienceMembership,
  visibility: post.visibility,
  audienceAll: post.audienceAll,
  includeFormer: post.includeFormer
}

export function selectPublishedCandidates<Columns extends SelectedFields>(
  database: Database,
  columns: Columns,
  filter: SQL | undefined
) {
  return database
    .select({ id: post.id, ...columns })
    .from(post)
    .leftJoin(user, eq(post.authorId, user.id))
    .leftJoin(associationMembership, currentAssociationOf(user.id))
    .leftJoin(editor, eq(post.lastEditorId, editor.id))
    .where(filter)
}

type PublishedRow = PostAttributes &
  Omit<NewsFeedEntry, "showAuthor" | "targets" | "publisher" | "publishedAt" | "body" | "lastEditorRecorded"> & {
    publishedAt: Date | null
    authorBanned: boolean | null
  }

/** Call in the same read-only transaction as the Post rows and relationship facts, so the targets agree with both. */
export async function publishedReadModels<Row extends PublishedRow>(
  rows: Row[],
  database: Database,
  access: RequestAuthorization,
  relationships: PostRelationships
) {
  if (rows.length === 0) return []
  const targets = await listTargets(
    database,
    rows.map(({ id }) => id)
  )
  const groupIds = [...rows, ...targets.map(({ groupId }) => ({ publisherGroupId: groupId }))]
    .map(({ publisherGroupId }) => publisherGroupId)
    .filter((id) => id !== null)
  const labels = await listGroupLabelParts(database, [...new Set(groupIds)])
  const labelOf = (groupId: string | null) => (groupId ? (labels.get(groupId) ?? null) : null)

  return rows.flatMap((row) => {
    if (!row.publishedAt) return []
    const audience = targets.filter(({ postId }) => postId === row.id)

    // The policy has the last word over the SQL filter that selected the row.
    const context = { post: row, relationships, targets: audience }
    if (!access.can({ action: "post.read", context })) return []

    const showAuthor = access.can({ action: "post.readAttribution", context })
    const showEditor = showAuthor && row.publisherGroupId !== null
    const showAllTargets = row.audienceAll || access.can({ action: "post.update", context })
    const shownTargets = audience.filter(
      (target) => showAllTargets || (access.actor !== null && matchesPostTarget(access.actor, target, relationships))
    )

    const {
      authorId: _authorId,
      authorBanned: _authorBanned,
      publisherGroupId: _publisherGroupId,
      firstPublishedAt: _firstPublishedAt,
      status: _status,
      visibility: _visibility,
      ...visible
    } = row
    return [
      {
        ...visible,
        publishedAt: row.publishedAt,
        publisher: labelOf(row.publisherGroupId),
        showAuthor,
        authorName: showAuthor ? row.authorName : null,
        authorImage: showAuthor ? authorImage(row) : null,
        authorIsFormer: showAuthor && row.authorIsFormer,
        lastEditorName: showEditor ? row.lastEditorName : null,
        lastEditorRecorded: showEditor && row.editedAt !== null,
        targets: shownTargets.map(({ postId: _, groupId, ...target }) => ({ ...target, group: labelOf(groupId) }))
      }
    ]
  })
}

/** Only a personal Post by an active member shows a picture, and only one that Hub stores for them. */
function authorImage({ publisherGroupId, authorId, authorBanned, authorImage }: PublishedRow) {
  if (publisherGroupId || !authorId || authorBanned) return null
  return avatarFileId(authorImage, authorId) ? authorImage : null
}

function listTargets(database: Database, postIds: string[]) {
  return database
    .select({
      postId: postTarget.postId,
      ...postTargetColumns
    })
    .from(postTarget)
    .where(inArray(postTarget.postId, postIds))
    .orderBy(postTarget.id)
}
