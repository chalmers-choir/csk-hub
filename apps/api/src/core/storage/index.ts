import { createHash } from "node:crypto"
import type { Storage } from "@chalmers-choir/storage"
import { and, eq, isNull, lt, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { storedObject } from "@/core/db/schema/storage"

type ObjectRecord = typeof storedObject.$inferSelect
export type ObjectReferenceCheck = (tx: Transaction, object: ObjectRecord) => Promise<boolean>

function digest(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex")
}

export async function recordUpload(database: Database, object: { version: string; key: string; bytes: Uint8Array }) {
  await database.insert(storedObject).values({
    version: object.version,
    key: object.key,
    digest: digest(object.bytes),
    retireAt: sql`now()+interval '1 day'`
  })
}

export async function writeUpload(
  tx: Transaction,
  storage: Storage,
  { version, bytes, type }: { version: string; bytes: Uint8Array; type: string }
) {
  // Hold the durable intent lock through verification and publication; cleanup skips locked rows.
  const [intent] = await tx.select().from(storedObject).where(eq(storedObject.version, version)).for("update")
  if (!intent || !intent.retireAt || digest(bytes) !== intent.digest) throw new Error("Invalid upload intent")
  await storage.write(intent.key, bytes, type)
  if (digest(await storage.read(intent.key)) !== intent.digest) throw new Error("Storage verification failed")
}

export async function publishUpload(tx: Transaction, version: string) {
  await tx.update(storedObject).set({ retireAt: null }).where(eq(storedObject.version, version))
}

export async function retireObject(tx: Transaction, key: string) {
  await tx
    .update(storedObject)
    .set({ retireAt: sql`now()+interval '30 days'` })
    .where(and(eq(storedObject.key, key), isNull(storedObject.retireAt)))
}

export async function readVerifiedObject(storage: Storage, object: Pick<ObjectRecord, "key" | "digest">) {
  const bytes = await storage.read(object.key)
  if (digest(bytes) !== object.digest) throw new Error("Damaged stored object")
  return bytes
}

export async function cleanStorage(database: Database, storage: Storage, isReferenced: ObjectReferenceCheck) {
  await database.transaction(async (tx) => {
    const due = await tx
      .select()
      .from(storedObject)
      .where(lt(storedObject.retireAt, sql`now()`))
      .orderBy(storedObject.retireAt)
      .limit(20)
      .for("update", { skipLocked: true })
    for (const object of due) {
      // Unknown reference types must be treated as live by the host.
      if (await isReferenced(tx, object)) continue
      await storage.delete(object.key)
      await tx.delete(storedObject).where(eq(storedObject.version, object.version))
    }
  })
}

export async function checkStorage(database: Database, storage: Storage) {
  await storage.ready()
  const [overdue] = await database
    .select({ version: storedObject.version })
    .from(storedObject)
    .where(lt(storedObject.retireAt, sql`now()-interval '1 hour'`))
    .limit(1)
  if (overdue) throw new Error("Storage cleanup overdue")
  const [sample] = await database
    .select()
    .from(storedObject)
    .where(isNull(storedObject.retireAt))
    .orderBy(sql`random()`)
    .limit(1)
  if (sample) await storage.stat(sample.key)
}
