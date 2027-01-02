import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { asc, eq } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { userPreferences } from "@/core/db/schema/user-preferences"
import { userPreferencesSchema } from "@/core/preferences/schema"
import { queueCoalescedActivity } from "@/core/realtime/outbox"
import { activeConversationUsers } from "../../activity"

/** Many members of a group open a new Message at about the same time. */
const GROUP_RECEIPT_DELAY_MS = 2_000

/** Sharing is reciprocal: someone who keeps their own receipts to themselves gets nobody else's. */
async function sharingMembers(database: Database, conversationId: string, userId: string) {
  const participants = activeConversationUsers(database, conversationId).as("participants")
  const rows = await database
    .select({
      id: participants.id,
      name: participants.name,
      image: user.image,
      lastReadSequence: participants.lastReadSequence,
      joinedAt: participants.joinedAt,
      preferences: userPreferences.preferences
    })
    .from(participants)
    .innerJoin(user, eq(user.id, participants.id))
    .leftJoin(userPreferences, eq(userPreferences.userId, participants.id))
    .orderBy(asc(participants.name), asc(participants.id))
  const sharing = rows.filter((row) => userPreferencesSchema.parse(row.preferences).readReceipts)
  return sharing.some((row) => row.id === userId) ? sharing : []
}

export async function readReceipts(database: Database, conversationId: string, userId: string) {
  const members = await sharingMembers(database, conversationId, userId)
  return members
    .filter((row) => row.id !== userId)
    .map(({ id, name, image, lastReadSequence, joinedAt }) => ({
      id,
      name,
      image: avatarFileId(image, id) ? image : null,
      lastReadSequence,
      joinedAt
    }))
}

/** Everyone who shares receipts sees the reader's new position, not only authors of messages they read. */
export async function queueReadReceipts(
  tx: Transaction,
  { conversationId, userId, group }: { conversationId: string; userId: string; group: boolean }
) {
  if (!getEnv().REDIS_URL) return
  const members = await sharingMembers(tx, conversationId, userId)
  await queueCoalescedActivity(
    tx,
    members.filter((row) => row.id !== userId).map((row) => row.id),
    { kind: "conversation.receipts.changed", conversationId },
    group ? GROUP_RECEIPT_DELAY_MS : 0
  )
}
