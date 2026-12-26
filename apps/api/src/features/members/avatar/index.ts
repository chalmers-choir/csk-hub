import { createHash } from "node:crypto"
import { type Storage, StorageError } from "@chalmers-choir/storage"
import { and, eq, isNull, lt, sql } from "drizzle-orm"
import sharp from "sharp"
import type { Database } from "@/core/db"
import { retireAvatar } from "@/core/db/avatar"
import { avatarObject } from "@/core/db/schema/avatar"
import { user } from "@/core/db/schema/auth"
import { requireActiveViewer } from "../service"

function digest(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex")
}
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

export async function changeAvatar(database: Database, objects: Storage, owner: string, bytes: Buffer | null) {
  await requireActiveViewer(database, owner)
  const version = crypto.randomUUID()
  if (bytes)
    await database
      .insert(avatarObject)
      .values({ owner, version, digest: digest(bytes), retireAt: sql`now()+interval '1 day'` })
  await database.transaction(async (tx) => {
    // Lock the durable intent across PUT and verification. A janitor skips this version until commit.
    if (bytes) {
      const [intent] = await tx.select().from(avatarObject).where(eq(avatarObject.version, version)).for("update")
      if (!intent) throw new Error("Expired upload")
      const name = key(owner, version)
      await objects.write(name, bytes, "image/webp")
      if (digest(await objects.read(name)) !== intent.digest) throw new Error("Storage verification failed")
    }
    await requireActiveViewer(tx, owner, true)
    await retireAvatar(tx, owner)
    if (bytes) await tx.update(avatarObject).set({ retireAt: null }).where(eq(avatarObject.version, version))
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
      .select({ digest: avatarObject.digest })
      .from(avatarObject)
      .innerJoin(user, eq(user.id, avatarObject.owner))
      .where(
        and(
          eq(user.id, owner),
          eq(user.image, path(owner, version)),
          eq(avatarObject.version, version),
          isNull(avatarObject.retireAt)
        )
      )
    return record
  }
  const record = await current()
  if (!record) return null
  try {
    const bytes = await objects.read(key(owner, version))
    if (digest(bytes) !== record.digest) throw new Error("Damaged avatar")
    return (await current()) ? bytes : null
  } catch (error) {
    if (error instanceof StorageError && error.kind === "missing") return null
    throw error
  }
}

export async function cleanAvatars(database: Database, objects: Storage) {
  return database.transaction(async (tx) => {
    const due = await tx
      .select()
      .from(avatarObject)
      .where(lt(avatarObject.retireAt, sql`now()`))
      .orderBy(avatarObject.retireAt)
      .limit(20)
      .for("update", { skipLocked: true })
    for (const { owner, version } of due) {
      const [live] = await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.image, path(owner, version)))
      if (live) continue
      await objects.delete(key(owner, version))
      await tx.delete(avatarObject).where(eq(avatarObject.version, version))
    }
  })
}

// Sample a current object without reading any member data into the log.
export async function checkAvatars(database: Database, objects: Storage) {
  await objects.ready()
  const [overdue] = await database
    .select({ version: avatarObject.version })
    .from(avatarObject)
    .where(lt(avatarObject.retireAt, sql`now()-interval '1 hour'`))
    .limit(1)
  if (overdue) throw new Error("Avatar cleanup overdue")
  const [sample] = await database
    .select()
    .from(avatarObject)
    .where(isNull(avatarObject.retireAt))
    .orderBy(sql`random()`)
    .limit(1)
  if (sample) await objects.stat(key(sample.owner, sample.version))
}
