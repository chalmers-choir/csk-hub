import { StorageError } from "@chalmers-choir/storage"
import { and, eq } from "drizzle-orm"
import sharp from "sharp"
import type { Database, Transaction } from "@/core/db"
import { memberAvatar } from "@/core/db/schema/member-avatar"
import type { ManagedStorage } from "@/core/storage"
import { user } from "@/core/db/schema/auth"
import { requireActiveViewer } from "../service"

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

export async function retireAvatar(tx: Transaction, storage: ManagedStorage, owner: string) {
  const [current] = await tx
    .delete(memberAvatar)
    .where(eq(memberAvatar.userId, owner))
    .returning({ fileId: memberAvatar.fileId })
  if (current) await storage.retire(tx, current.fileId)
}

export async function changeAvatar(database: Database, storage: ManagedStorage, owner: string, bytes: Buffer | null) {
  await requireActiveViewer(database, owner)

  async function attach(tx: Transaction, fileId: string | null) {
    await requireActiveViewer(tx, owner, true)
    await retireAvatar(tx, storage, owner)
    if (fileId) await tx.insert(memberAvatar).values({ userId: owner, fileId })
    await tx
      .update(user)
      .set({ image: fileId ? path(owner, fileId) : null })
      .where(eq(user.id, owner))
  }

  if (bytes) await storage.save(bytes, "image/webp", attach)
  else await database.transaction((tx) => attach(tx, null))
}

export async function readAvatar(
  database: Database,
  storage: ManagedStorage,
  viewer: string,
  owner: string,
  version: string
) {
  async function current() {
    await requireActiveViewer(database, viewer)
    await requireActiveViewer(database, owner)
    const [record] = await database
      .select({ fileId: memberAvatar.fileId })
      .from(memberAvatar)
      .innerJoin(user, eq(user.id, memberAvatar.userId))
      .where(
        and(eq(memberAvatar.userId, owner), eq(memberAvatar.fileId, version), eq(user.image, path(owner, version)))
      )
    return record
  }
  const record = await current()
  if (!record) return null
  try {
    const bytes = await storage.read(record.fileId)
    return (await current()) ? bytes : null
  } catch (error) {
    if (error instanceof StorageError && error.kind === "missing") return null
    throw error
  }
}
