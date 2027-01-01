import { MAX_INLINE_PHOTOS, photoIds } from "@csk-hub/shared/features/rich-text/document"
import type { JSONContent } from "@tiptap/core"
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { contentPhoto } from "@/core/db/schema/content-photos"
type Retirement = { retire: (tx: Transaction, id: string) => Promise<void> }

export class PhotoUnavailable extends Error {}

type Parent = { postId: string; eventId?: never } | { eventId: string; postId?: never }

function belongsTo(parent: Parent) {
  return parent.postId !== undefined ? eq(contentPhoto.postId, parent.postId) : eq(contentPhoto.eventId, parent.eventId)
}

export async function stagePhoto(tx: Transaction, uploaderId: string, fileId: string) {
  // Serialize the upload quota per member, including overlapping requests.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${uploaderId}, 6513))`)
  const count = await tx.$count(
    contentPhoto,
    and(eq(contentPhoto.uploaderId, uploaderId), isNotNull(contentPhoto.expiresAt))
  )
  if (count >= MAX_INLINE_PHOTOS * 3) throw new PhotoUnavailable()
  await tx.insert(contentPhoto).values({ fileId, uploaderId, expiresAt: sql`now() + interval '1 day'` })
}

/** The parent is locked by its write command. New images must be unexpired uploads of this actor;
 * existing images can be retained by any authorized editor of the same parent. */
export async function syncContentPhotos(
  tx: Transaction,
  storage: Retirement | undefined,
  parent: Parent,
  document: JSONContent | null,
  actorId: string | null
) {
  const ids = photoIds(document)
  const rows = await tx
    .select()
    .from(contentPhoto)
    .where(or(belongsTo(parent), inArray(contentPhoto.fileId, ids)))
    .orderBy(contentPhoto.fileId)
    .for("update")
  const existing = rows.filter((row) => (parent.postId ? row.postId === parent.postId : row.eventId === parent.eventId))
  if (ids.length > MAX_INLINE_PHOTOS) throw new PhotoUnavailable()
  for (const id of ids) {
    if (existing.some((row) => row.fileId === id)) continue
    const [attached] = await tx
      .update(contentPhoto)
      .set({ postId: parent.postId ?? null, eventId: parent.eventId ?? null, uploaderId: null, expiresAt: null })
      .where(
        and(
          eq(contentPhoto.fileId, id),
          actorId ? eq(contentPhoto.uploaderId, actorId) : sql`false`,
          isNull(contentPhoto.postId),
          isNull(contentPhoto.eventId),
          sql`${contentPhoto.expiresAt} > clock_timestamp()`
        )
      )
      .returning({ fileId: contentPhoto.fileId })
    if (!attached) throw new PhotoUnavailable()
  }
  for (const row of existing) {
    if (ids.includes(row.fileId)) continue
    if (!storage) throw new PhotoUnavailable()
    await tx.delete(contentPhoto).where(eq(contentPhoto.fileId, row.fileId))
    await storage.retire(tx, row.fileId)
  }
}

export async function expirePendingPhotos(database: Database, storage: Retirement) {
  await database.transaction(async (tx) => {
    const expired = await tx
      .select({ fileId: contentPhoto.fileId })
      .from(contentPhoto)
      .where(
        and(
          isNotNull(contentPhoto.expiresAt),
          or(isNull(contentPhoto.uploaderId), sql`${contentPhoto.expiresAt} <= now()`)
        )
      )
      .orderBy(contentPhoto.fileId)
      .limit(1000)
      .for("update", { skipLocked: true })
    for (const { fileId } of expired) {
      await tx.delete(contentPhoto).where(eq(contentPhoto.fileId, fileId))
      await storage.retire(tx, fileId)
    }
  })
}
