import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import { and, desc, eq, isNull } from "drizzle-orm"
import type { Database } from "@/core/db"
import { associationMembership } from "@/core/db/schema/association-membership"

/** A User's Association membership status today, or null without one. */
export async function getAssociationStatus(database: Database, userId: string): Promise<AssociationStatus | null> {
  const [current] = await database
    .select({ status: associationMembership.status })
    .from(associationMembership)
    .where(and(eq(associationMembership.userId, userId), isNull(associationMembership.endDate)))
  return current?.status ?? null
}

/** Every status a User has had and when, newest first. */
export function listAssociationPeriods(database: Database, userId: string) {
  return database
    .select({
      id: associationMembership.id,
      status: associationMembership.status,
      startDate: associationMembership.startDate,
      endDate: associationMembership.endDate
    })
    .from(associationMembership)
    .where(eq(associationMembership.userId, userId))
    .orderBy(desc(associationMembership.startDate))
}
