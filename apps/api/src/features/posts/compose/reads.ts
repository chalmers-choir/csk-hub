import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { desc, eq } from "drizzle-orm"
import { addressablePastTypes, isCurrentGroup } from "@/core/authz/group-policies"
import { canAddressPostGroup, canManagePostsOf, canRepresentPostGroup } from "@/core/authz/post-policies"
import { post, postTarget, postTargetColumns } from "@/core/db/schema/posts"
import { getPostAuthorizationFacts, listGroupLabelParts } from "@/features/org-structure"
import {
  editableUnpublishedVisibility,
  getPostReadScope,
  hiddenWhenDenied,
  POST_READ,
  type PostAccess
} from "../access"
import { isPostId } from "../post-id"

/* What the Post editor needs: the actor's drafts, one Post to edit, and whom they may address. */

export type DraftSummary = { id: string; title: string; savedAt: Date; recalled: boolean }
export type EditablePost = {
  id: string
  title: string
  body: RichTextDocument
  state: "draft" | "published"
  savedAt: Date
  publisherGroupId: string | null
  audienceMembership?: NonNullable<typeof post.$inferSelect.audienceMembership>
  visibility?: NonNullable<typeof post.$inferSelect.visibility>
  audienceAll: boolean
  includeFormer: boolean
  targets: Pick<typeof postTarget.$inferSelect, keyof typeof postTargetColumns>[]
  revision: number
  identityFixed: boolean
  recalled: boolean
  canRepublish: boolean
  /** Only private Drafts can be discarded; a Recalled Group Post stays with its Group. */
  canDiscard: boolean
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
          status: post.status
        })
        .from(post)
        .where(editableUnpublishedVisibility(actor, relationships))
        .orderBy(desc(post.updatedAt))
      return rows.map(({ status, ...row }) => ({
        ...row,
        recalled: status === "Recalled"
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

  return withAccess(
    async (access, tx): Promise<EditablePost | null> => {
      const { relationships } = await getPostReadScope(tx, access)
      const [row] = await tx.select().from(post).where(eq(post.id, postId))
      access.requirePermission({ action: "post.update", context: { post: row ?? null, relationships } })
      if (!row) return null

      const targets = await tx
        .select({
          ...postTargetColumns
        })
        .from(postTarget)
        .where(eq(postTarget.postId, postId))

      const recalled = row.status === "Recalled"
      const context = { post: row, relationships }
      return {
        id: row.id,
        title: row.title,
        body: row.body,
        savedAt: row.updatedAt,
        state: row.status === "Published" ? "published" : "draft",
        publisherGroupId: row.publisherGroupId,
        ...(row.audienceMembership ? { audienceMembership: row.audienceMembership } : {}),
        ...(row.visibility ? { visibility: row.visibility } : {}),
        audienceAll: row.audienceAll,
        includeFormer: row.includeFormer,
        targets,
        revision: row.revision,
        identityFixed: row.firstPublishedAt !== null,
        recalled,
        canRepublish: recalled && access.can({ action: "post.publish", context }),
        canDiscard: access.can({ action: "post.discard", context })
      }
    },
    database,
    POST_READ
  ).catch(hiddenWhenDenied)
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
      const groups = relationships.groups.flatMap((group) => {
        const label = labels.get(group.id)
        return label ? [{ id: group.id, active: isCurrentGroup(group, relationships.today), label }] : []
      })
      const publishers = relationships.groups.filter((g) => canRepresentPostGroup(actor, g, relationships))
      // The Post being edited may come from an archived Group or last year's committee, which nobody publishes as now.
      const fixedPublisher = relationships.groups.find(
        (g) =>
          g.id === fixedPublisherId &&
          !publishers.includes(g) &&
          (actor.isAdmin || canManagePostsOf(actor, g, relationships))
      )
      const audiencesByPublisher: Record<string, string[]> = {}
      for (const publisher of [null, ...publishers, ...(fixedPublisher ? [fixedPublisher] : [])]) {
        audiencesByPublisher[publisher?.id ?? ""] = relationships.groups
          .filter((target) => canAddressPostGroup(actor, target, publisher, relationships))
          .map((g) => g.id)
      }
      return {
        groups,
        publisherIds: publishers.map((p) => p.id),
        audiencesByPublisher,
        pastGroupTypes: addressablePastTypes(actor, relationships)
      }
    },
    database,
    POST_READ
  )
}
export type PostComposeOptions = Awaited<ReturnType<typeof getPostComposeOptions>>
