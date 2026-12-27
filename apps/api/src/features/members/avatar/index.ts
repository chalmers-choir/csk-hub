import { type Storage, StorageError } from "@chalmers-choir/storage"
import { and, eq, isNull } from "drizzle-orm"
import sharp from "sharp"
import type { Database, Transaction } from "@/core/db"
import { storedObject } from "@/core/db/schema/storage"
import { publishUpload, readVerifiedObject, recordUpload, retireObject, writeUpload } from "@/core/storage"
import { user } from "@/core/db/schema/auth"
import { requireActiveViewer } from "../service"

function key(owner: string, version: string) {
  return `avatars/${owner}/${version}.webp`
}
function path(owner: string, version: string) {
  return `/api/v1/members/${owner}/avatar/${version}`
}

export async function normalizeAvatar(bytes: Buffer) {
  if (!bytes.length || bytes.length > 750000) return null
  try {
    const image = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" })
    const meta = await image.metadata()
    if (
      !["jpeg", "png", "webp"].includes(meta.format) ||
      meta.width > 8192 ||
      meta.height > 8192 ||
      (meta.pages ?? 1) > 1
    )
      return null
    // libpng can silently decode only the first frame.
    if (meta.format === "png") {
      for (let i = 8; i + 8 <= bytes.length; i += 12 + bytes.readUInt32BE(i)) {
        if (bytes.toString("ascii", i + 4, i + 8) === "acTL") return null
      }
    }
    return await image.autoOrient().resize(512, 512).webp({ quality: 85 }).toBuffer()
  } catch {
    return null
  }
}

/** Retire the exact current picture, not every object belonging to the member. */
export async function retireAvatar(tx: Transaction, owner: string, image: string | null) {
  const prefix = `/api/v1/members/${owner}/avatar/`
  if (image?.startsWith(prefix)) {
    const version = image.slice(prefix.length)
    await retireObject(tx, key(owner, version))
  }
}

/** Returns true for unknown object types until another feature registers its reference check. */
export async function isAvatarReferenced(tx: Transaction, object: typeof storedObject.$inferSelect) {
  const match = /^avatars\/([a-zA-Z0-9_-]+)\/([a-f0-9-]+)\.webp$/.exec(object.key)
  if (!match || match[2] !== object.version) return true
  const [live] = await tx
    .select({ id: user.id })
    .from(user)
    .where(eq(user.image, path(match[1], object.version)))
  return Boolean(live)
}

export async function changeAvatar(database: Database, objects: Storage, owner: string, bytes: Buffer | null) {
  await requireActiveViewer(database, owner)
  const version = crypto.randomUUID()
  if (bytes) await recordUpload(database, { version, key: key(owner, version), bytes })

  await database.transaction(async (tx) => {
    if (bytes) await writeUpload(tx, objects, { version, bytes, type: "image/webp" })
    await requireActiveViewer(tx, owner, true)
    const [current] = await tx.select({ image: user.image }).from(user).where(eq(user.id, owner))
    await retireAvatar(tx, owner, current.image)
    if (bytes) await publishUpload(tx, version)
    await tx
      .update(user)
      .set({ image: bytes ? path(owner, version) : null })
      .where(eq(user.id, owner))
  })
}

export async function readAvatar(database: Database, objects: Storage, viewer: string, owner: string, version: string) {
  async function current() {
    await requireActiveViewer(database, viewer)
    await requireActiveViewer(database, owner)
    const [record] = await database
      .select({ key: storedObject.key, digest: storedObject.digest })
      .from(storedObject)
      .innerJoin(user, eq(user.id, owner))
      .where(
        and(
          eq(user.image, path(owner, version)),
          eq(storedObject.version, version),
          eq(storedObject.key, key(owner, version)),
          isNull(storedObject.retireAt)
        )
      )
    return record
  }
  const record = await current()
  if (!record) return null
  try {
    const bytes = await readVerifiedObject(objects, record)
    return (await current()) ? bytes : null
  } catch (error) {
    if (error instanceof StorageError && error.kind === "missing") return null
    throw error
  }
}
