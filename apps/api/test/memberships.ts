import { and, asc, eq, gt, isNull, lte, or } from "drizzle-orm"
import type { Db } from "@/core/db/client"
import { choirPlacement, directMembership, group, voicePeriod } from "@/core/db/schema/org-structure"
import { recordedMemberships } from "@/features/org-structure/recorded-memberships"

/** A Membership of any Group. One of a Section needs a Voice, and its Choir's comes first or is added. */
type Row = Omit<typeof directMembership.$inferInsert, "id" | "userId"> & { userId: string }

/** Writes Memberships past the rules of the commands: a Choir or Section becomes a placement or a Voice in it. */
export async function insertMemberships(db: Db, ...rows: Row[]) {
  for (const row of rows) {
    const { userId, groupId, startDate, endDate = null, voice } = row
    const [target] = await db.select().from(group).where(eq(group.id, groupId))
    if (target?.type === "choir") await insertPlacement(db, { userId, choirId: groupId, startDate, endDate })
    else if (target?.type !== "section" || !target.choirId) await db.insert(directMembership).values(row)
    else {
      const [own] = await db
        .select()
        .from(choirPlacement)
        .where(
          and(
            eq(choirPlacement.userId, userId),
            eq(choirPlacement.choirId, target.choirId),
            lte(choirPlacement.startDate, startDate),
            or(isNull(choirPlacement.endDate), gt(choirPlacement.endDate, startDate))
          )
        )
      const placement = own ?? (await insertPlacement(db, { userId, choirId: target.choirId, startDate, endDate }))
      const sung = { placementId: placement.id, startDate, sectionId: groupId, voice }
      await db
        .insert(voicePeriod)
        .values(sung)
        .onConflictDoUpdate({ target: [voicePeriod.placementId, voicePeriod.startDate], set: sung })
      if (endDate !== placement.endDate && endDate !== null)
        await db.insert(voicePeriod).values({ placementId: placement.id, startDate: endDate })
    }
  }
}

async function insertPlacement(db: Db, values: typeof choirPlacement.$inferInsert) {
  const [placement] = await db.insert(choirPlacement).values(values).returning()
  if (!placement) throw new Error("The placement was not created.")
  return placement
}

/** Everything recorded, of any period and oldest first, for one person or one Group. */
export function membershipsWhere(db: Db, { userId, groupId }: { userId?: string; groupId?: string }) {
  const recorded = recordedMemberships(db)
  return db
    .select()
    .from(recorded)
    .where(and(userId ? eq(recorded.userId, userId) : undefined, groupId ? eq(recorded.groupId, groupId) : undefined))
    .orderBy(asc(recorded.startDate))
}
