import type { VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { eq, isNotNull, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { choirPlacement, directMembership, voicePeriod } from "@/core/db/schema/org-structure"

/*
 * Memberships as they are recorded, apart from those a Position grants. A Choir placement is one of its
 * Choir, and each Voice in it one of the Section that sings it. Everything else is stored as it is.
 */

/** Every recorded Membership of any Group, as a subquery to join. Its user is null after Erasure. */
export function recordedMemberships(database: Database) {
  const voices = voicePeriods(database)
  const noFamily = sql<VoiceFamily | null>`null`.as("voice_family")
  return database
    .select({
      id: directMembership.id,
      userId: directMembership.userId,
      groupId: directMembership.groupId,
      startDate: directMembership.startDate,
      endDate: directMembership.endDate,
      voice: directMembership.voice,
      voiceFamily: directMembership.voiceFamily
    })
    .from(directMembership)
    .unionAll(
      database
        .select({
          id: choirPlacement.id,
          userId: choirPlacement.userId,
          groupId: sql<string>`${choirPlacement.choirId}`.as("group_id"),
          startDate: choirPlacement.startDate,
          endDate: choirPlacement.endDate,
          voice: sql<null>`null`.as("voice"),
          voiceFamily: noFamily
        })
        .from(choirPlacement)
    )
    .unionAll(
      database
        .select({
          id: voices.id,
          userId: voices.userId,
          groupId: sql<string>`${voices.sectionId}`.as("group_id"),
          startDate: voices.startDate,
          endDate: voices.endDate,
          voice: voices.voice,
          voiceFamily: noFamily
        })
        .from(voices)
        .where(isNotNull(voices.sectionId))
    )
    .as("recorded_membership")
}

/**
 * Every Voice period with its end, as a subquery: the day the next one begins, or the placement ends.
 * Leave out those without a Section outside it, since they end the one before.
 */
export function voicePeriods(database: Database) {
  const next = sql`lead(${voicePeriod.startDate}) over (partition by ${voicePeriod.placementId} order by ${voicePeriod.startDate})`
  return database
    .select({
      id: voicePeriod.id,
      placementId: voicePeriod.placementId,
      userId: choirPlacement.userId,
      sectionId: voicePeriod.sectionId,
      voice: voicePeriod.voice,
      startDate: voicePeriod.startDate,
      endDate: sql<string | null>`coalesce(${next}, ${choirPlacement.endDate})`.as("end_date")
    })
    .from(voicePeriod)
    .innerJoin(choirPlacement, eq(choirPlacement.id, voicePeriod.placementId))
    .as("voice_with_end")
}
