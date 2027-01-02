import { stockholmToday } from "@csk-hub/shared/core/dates"
import { eq, inArray } from "drizzle-orm"
import { associationMembership } from "@/core/db/schema/association-membership"
import { changeLog } from "@/core/db/schema/change-log"
import { positionAppointment } from "@/core/db/schema/org-structure"
import { userPreferences } from "@/core/db/schema/user-preferences"
import { accountId } from "./accounts"
import { PASSIVE_MEMBERS, type SeedDatabase } from "./data"

export async function seedDemoPreferencesAndLog(database: SeedDatabase) {
  await database
    .insert(userPreferences)
    .values({ userId: accountId("sexmasteriet"), preferences: { readReceipts: false } })
    .onConflictDoNothing()

  // Log snapshots of the fictional history, not actual requests or credentials.
  const periods = await database
    .select()
    .from(associationMembership)
    .where(inArray(associationMembership.userId, Object.values(PASSIVE_MEMBERS)))
  for (const period of periods.toSorted((a, b) => a.startDate.localeCompare(b.startDate))) {
    const { id, userId, status, startDate, endDate } = period
    await database.insert(changeLog).values({
      at: new Date(Math.min(Date.now(), new Date(`${startDate}T12:00:00Z`).getTime())),
      actorId: accountId("admin"),
      requestId: `demo-association:${id}`,
      command: periods.some((p) => p.userId === userId && p.endDate === startDate)
        ? "changeAssociationStatus"
        : "inviteUser",
      recordKind: "association",
      recordId: id,
      subjectUserId: userId,
      after: { status, startDate, endDate }
    })
  }
  const today = stockholmToday()
  const appointments = await database
    .select()
    .from(positionAppointment)
    .where(eq(positionAppointment.userId, accountId("konsertmastare")))
  for (const { id, userId, positionCode, contextGroupId, startDate, endDate } of appointments) {
    if (startDate > today) continue
    await database.insert(changeLog).values({
      at: new Date(Math.min(Date.now(), new Date(`${startDate}T12:00:00Z`).getTime())),
      actorId: accountId("admin"),
      requestId: `demo-appointment:${id}`,
      command: "fillPosition",
      recordKind: "appointment",
      recordId: id,
      subjectUserId: userId,
      groupId: contextGroupId,
      after: { groupId: contextGroupId, positionCode, startDate, endDate }
    })
  }
}
