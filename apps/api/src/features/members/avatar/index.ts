import { avatarFileId, avatarUrl } from "@csk-hub/shared/core/navigation/site"
import { StorageError } from "@chalmers-choir/storage"
import { and, eq } from "drizzle-orm"
import sharp from "sharp"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { storedFiles } from "@/core/db/schema/storage"
import type { ManagedStorage } from "@/core/storage"
import { requireActiveViewer } from "../service"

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

/** The URL is the sole reference. Serialize changes to the owner and update it with retirement. */
async function setAvatar(
  tx: Transaction,
  storage: ManagedStorage,
  origin: string,
  owner: string,
  fileId: string | null
) {
  const [current] = await tx.select({ image: user.image }).from(user).where(eq(user.id, owner)).for("no key update")
  if (!current) throw new Error("User not found")
  const previous = avatarFileId(current.image, owner, origin)
  await tx
    .update(user)
    .set({ image: fileId ? avatarUrl(origin, owner, fileId) : null })
    .where(eq(user.id, owner))
  if (!previous) return
  // A dangling URL must not prevent replacing the picture or erasing the account.
  const [live] = await tx
    .select({ id: storedFiles.id })
    .from(storedFiles)
    .where(eq(storedFiles.liveId, previous))
    .for("update")
  if (live) await storage.retire(tx, live.id)
}

export function retireAvatar(tx: Transaction, storage: ManagedStorage, origin: string, owner: string) {
  return setAvatar(tx, storage, origin, owner, null)
}

export async function changeAvatar(
  database: Database,
  storage: ManagedStorage,
  origin: string,
  owner: string,
  bytes: Buffer | null
) {
  await requireActiveViewer(database, owner)

  async function attach(tx: Transaction, fileId: string | null) {
    await requireActiveViewer(tx, owner, true)
    await setAvatar(tx, storage, origin, owner, fileId)
  }

  if (bytes) await storage.save(bytes, "image/webp", attach)
  else await database.transaction((tx) => attach(tx, null))
}

export async function readAvatar(
  database: Database,
  storage: ManagedStorage,
  origin: string,
  viewer: string,
  owner: string,
  version: string
) {
  async function current() {
    await requireActiveViewer(database, viewer)
    await requireActiveViewer(database, owner)
    const [record] = await database
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.id, owner), eq(user.image, avatarUrl(origin, owner, version))))
    return Boolean(record)
  }
  if (!(await current())) return null
  try {
    const bytes = await storage.read(version)
    return (await current()) ? bytes : null
  } catch (error) {
    if (error instanceof StorageError && error.kind === "missing") return null
    throw error
  }
}
