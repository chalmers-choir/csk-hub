import { eq, sql } from "drizzle-orm"
import type { Transaction } from "@/core/db"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { RuleViolation } from "./operation"

export type GroupRow = typeof group.$inferSelect

/** Locks the group against concurrent archiving for the rest of the command. */
export async function requireGroup(tx: Transaction, groupId: string): Promise<GroupRow> {
  const [row] = await tx.select().from(group).where(eq(group.id, groupId)).for("share")
  if (!row) throw new RuleViolation("group-not-found")
  return row
}

/** Locks an appointment against a correction that moves it to another person, Position or Group. */
export async function lockAppointment(tx: Transaction, appointmentId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-structure:appointment:${appointmentId}`}))`)
  const [appointment] = await tx.select().from(positionAppointment).where(eq(positionAppointment.id, appointmentId))
  return appointment
}

/** Refuses one that an erased User left behind, since there is no person to lock or check. */
export async function requireAppointment(tx: Transaction, appointmentId: string) {
  const appointment = await lockAppointment(tx, appointmentId)
  if (!appointment || appointment.userId === null) throw new RuleViolation("not-holding-position")
  return { ...appointment, userId: appointment.userId }
}
