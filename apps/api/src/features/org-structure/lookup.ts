import { and, eq, isNull } from "drizzle-orm"
import type { Transaction } from "@/core/db"
import { directMembership, group } from "@/core/db/schema/org-structure"
import { RuleViolation } from "./operation"

export type GroupRow = typeof group.$inferSelect

/** Locks the group against concurrent archiving for the rest of the command. */
export async function requireGroup(tx: Transaction, groupId: string): Promise<GroupRow> {
  const [row] = await tx.select().from(group).where(eq(group.id, groupId)).for("share")
  if (!row) throw new RuleViolation("group-not-found")
  return row
}

export async function findCurrentMembership(tx: Transaction, userId: string, groupId: string) {
  const [row] = await tx
    .select()
    .from(directMembership)
    .where(
      and(eq(directMembership.userId, userId), eq(directMembership.groupId, groupId), isNull(directMembership.endDate))
    )
  return row
}
