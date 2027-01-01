import { stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType, sectionName } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, asc, eq } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import type { Database, Transaction } from "@/core/db"
import { endsAfter } from "@/core/db/periods"
import { directMembership, group } from "@/core/db/schema/org-structure"
import { lockUser } from "../operation"

/** A Voice someone is placed to sing, now or later, and what that makes them: B2 in KK is a KKB2. */
export type PlacedVoice = { voice: VoiceDivision; singsAs: string }

export async function listPlacedVoices(database: Database, userId: string): Promise<PlacedVoice[]> {
  const choir = alias(group, "placed_choir")
  const rows = await database
    .selectDistinct({ voice: directMembership.voice, choirName: choir.name })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .innerJoin(choir, eq(choir.id, group.choirId))
    .where(
      and(
        eq(directMembership.userId, userId),
        eq(group.type, GroupType.Section),
        eq(group.active, true),
        endsAfter(directMembership, stockholmToday())
      )
    )
    .orderBy(asc(choir.name), asc(directMembership.voice))
  return rows.flatMap(({ voice, choirName }) =>
    voice === null ? [] : [{ voice, singsAs: sectionName(choirName, voice) }]
  )
}

/** Also keeps the User from being placed anywhere else until the transaction ends. */
export async function lockPlacedVoices(tx: Transaction, userId: string) {
  await lockUser(tx, userId)
  return listPlacedVoices(tx, userId)
}
