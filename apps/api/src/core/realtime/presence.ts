import { and, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { session, user } from "@/core/db/schema/auth"
import { isOwnValidSession } from "./access"
import { activityStreamKey, type ConnectActivityBroker } from "./broker"

const ONLINE_SECONDS = 90
const COMMAND_TIMEOUT = { timeout: 2_000 }

export function presenceKey(sessionId: string) {
  return `${activityStreamKey(sessionId)}:online`
}

/** Marks this session's User as online until the flag expires. */
export async function renewPresence(connect: ConnectActivityBroker | undefined, sessionId: string) {
  if (!connect) return
  try {
    const client = await connect()
    await client.withCommandOptions(COMMAND_TIMEOUT).set(presenceKey(sessionId), "1", { EX: ONLINE_SECONDS })
  } catch {
    // Presence is optional and the next heartbeat retries.
  }
}

/** Those of these Users who are online on any device. Without Redis, nobody is. */
export async function onlineMembers(database: Database, connect: ConnectActivityBroker | undefined, userIds: string[]) {
  if (!connect) return []
  // Starting from valid sessions means that signing out on one device counts at once, and only for that device.
  const sessions = await database
    .select({ id: session.id, userId: session.userId })
    .from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .where(and(inArray(session.userId, userIds), isOwnValidSession()))
  if (!sessions.length) return []
  const flags = await readFlags(
    connect,
    sessions.map(({ id }) => presenceKey(id))
  )
  const online = sessions.filter((_, index) => flags[index] === "1")
  return [...new Set(online.map(({ userId }) => userId))]
}

async function readFlags(connect: ConnectActivityBroker, keys: string[]) {
  try {
    const client = await connect()
    return await client.withCommandOptions(COMMAND_TIMEOUT).mGet(keys)
  } catch {
    return []
  }
}
