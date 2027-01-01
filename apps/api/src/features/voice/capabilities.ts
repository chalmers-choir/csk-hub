import { isVoiceDivision, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { eq, inArray, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { voiceCapability } from "@/core/db/schema/voice"

export type SetVoiceCapabilitiesResult = { success: true } | { success: false; error: "capability-not-a-division" }

/**
 * Replaces what a user can sing, in divisions only: someone who can sing B can sing B1 and B2. The
 * caller keeps the Voices they are placed to sing. Given a transaction, it nests as a savepoint.
 */
export async function setVoiceCapabilities(
  database: Database,
  { userId, voices }: { userId: string; voices: VoiceDivision[] }
): Promise<SetVoiceCapabilitiesResult> {
  // The type rules families out, but callers may hold a widened Voice.
  if (!voices.every(isVoiceDivision)) return { success: false, error: "capability-not-a-division" }

  await database.transaction(async (tx) => {
    // Serializes concurrent replacements for one user, which would otherwise collide on the key.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`voice:user:${userId}`}))`)
    await tx.delete(voiceCapability).where(eq(voiceCapability.userId, userId))
    const distinct = [...new Set(voices)]
    if (distinct.length > 0) await tx.insert(voiceCapability).values(distinct.map((voice) => ({ userId, voice })))
  })
  return { success: true }
}

/** Adds one Voice to what a user can sing. */
export async function addVoiceCapability(
  database: Database,
  { userId, voice }: { userId: string; voice: VoiceDivision }
) {
  await database.insert(voiceCapability).values({ userId, voice }).onConflictDoNothing()
}

export async function listVoiceCapabilities(database: Database, userId: string): Promise<VoiceDivision[]> {
  const rows = await database
    .select({ voice: voiceCapability.voice })
    .from(voiceCapability)
    .where(eq(voiceCapability.userId, userId))
    .orderBy(voiceCapability.voice)
  return rows.map(({ voice }) => voice)
}

export async function listVoiceCapabilitiesByUser(database: Database, userIds?: string[]) {
  if (userIds?.length === 0) return new Map<string, VoiceDivision[]>()
  const rows = await database
    .select()
    .from(voiceCapability)
    .where(userIds ? inArray(voiceCapability.userId, userIds) : undefined)
  const grouped = Map.groupBy(rows, ({ userId }) => userId)
  return new Map([...grouped].map(([id, capabilities]) => [id, capabilities.map(({ voice }) => voice)]))
}

// If a profile change and publication overlap, the one that commits second must see the first
// when choosing refresh recipients. Publications can take the shared lock concurrently.
export async function lockVoiceCapabilityAudience(tx: Transaction, mode: "shared" | "exclusive") {
  await tx.execute(
    mode === "shared"
      ? sql`select pg_advisory_xact_lock_shared(hashtext('voice:audience'))`
      : sql`select pg_advisory_xact_lock(hashtext('voice:audience'))`
  )
}
