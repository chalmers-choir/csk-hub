import { and, eq, gt, inArray, isNull, or } from "drizzle-orm"
import type { Database } from "@/core/db"
import { session, user } from "@/core/db/schema/auth"
import { activityStreamKey, type ConnectActivityBroker } from "./broker"

export function presenceKey(sessionId: string) {
  return `${activityStreamKey(sessionId)}:online`
}

export async function renewPresence(connect: ConnectActivityBroker | undefined, sessionId: string) {
  if (!connect) return
  try {
    const client = await connect()
    await client.withCommandOptions({ timeout: 2000 }).set(presenceKey(sessionId), "1", { EX: 90 })
  } catch {
    // Presence is optional and the next heartbeat retries.
  }
}

export async function onlineMembers(database: Database, connect: ConnectActivityBroker | undefined, userIds: string[]) {
  if (!connect) return []
  // A revoked session stops counting immediately, independently of the User's other devices.
  const sessions = await database
    .select({ id: session.id, userId: session.userId })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .where(
      and(
        inArray(session.userId, userIds),
        gt(session.expiresAt, new Date()),
        isNull(session.impersonatedBy),
        or(eq(user.banned, false), isNull(user.banned))
      )
    )
  if (!sessions.length) return []
  try {
    const client = await connect()
    const online = await client.withCommandOptions({ timeout: 2000 }).mGet(sessions.map((row) => presenceKey(row.id)))
    return [...new Set(sessions.filter((_, index) => online[index] === "1").map((row) => row.userId))]
  } catch {
    return []
  }
}
