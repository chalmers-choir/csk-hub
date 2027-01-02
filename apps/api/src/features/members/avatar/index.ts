import { AVATAR_SIZE, MAX_AVATAR_BYTES, SMALL_AVATAR_SIZE } from "@csk-hub/shared/shared/avatar-image"
import { avatarFileId, avatarUrl } from "@csk-hub/shared/shared/avatar-url"
import { StorageError } from "@chalmers-choir/storage"
import { and, eq, isNull, or } from "drizzle-orm"
import sharp from "sharp"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { storedFiles } from "@/core/db/schema/storage"
import type { ManagedStorage } from "@/core/storage"
import { requireActiveViewer } from "../service"

export async function normalizeAvatar(bytes: Buffer) {
  if (!bytes.length || bytes.length > MAX_AVATAR_BYTES) return null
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
    return await image.autoOrient().resize(AVATAR_SIZE, AVATAR_SIZE).webp({ quality: 85 }).toBuffer()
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

export const memberAvatarReadScope = "api:csk-hub.members.avatar.read"

type AvatarAccess = { viewer: string; version: string } | { viewer?: never; version?: never }

/** The file with the member's current picture, or null if `access` doesn't cover it. */
export async function currentAvatarFile(database: Database, origin: string, owner: string, access: AvatarAccess) {
  if (access.viewer) await requireActiveViewer(database, access.viewer)
  const [record] = await database
    .select({ image: user.image })
    .from(user)
    .where(and(eq(user.id, owner), or(eq(user.banned, false), isNull(user.banned))))
  const fileId = avatarFileId(record?.image, owner, origin)
  return access.version && access.version !== fileId ? null : fileId
}

export function shrinkAvatar(bytes: Uint8Array) {
  return sharp(bytes).resize(SMALL_AVATAR_SIZE, SMALL_AVATAR_SIZE).webp({ quality: 85 }).toBuffer()
}

export async function readAvatar(
  database: Database,
  storage: ManagedStorage,
  origin: string,
  owner: string,
  access: AvatarAccess
) {
  const current = () => currentAvatarFile(database, origin, owner, access)
  const fileId = await current()
  if (!fileId) return null
  try {
    const bytes = await storage.read(fileId)
    return (await current()) === fileId ? bytes : null
  } catch (error) {
    if (error instanceof StorageError && error.kind === "missing") return null
    throw error
  }
}
