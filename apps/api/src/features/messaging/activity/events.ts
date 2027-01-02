import { defaultLocale } from "@csk-hub/shared/core/i18n/locales"
import { messageParts, internalPage } from "@csk-hub/shared/features/references"
import { getUserPreferences } from "@/core/preferences"
import { mentionNotice } from "@/core/realtime/mentions"
import { conversationPath } from "@csk-hub/shared/core/navigation/site"
import type { ActivityToastText } from "@csk-hub/shared/core/realtime/toast-text"
import { and, eq, isNull, or, sql } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import type { Database, Transaction } from "@/core/db"
import { activityDelivery } from "@/core/db/schema/activity"
import { user } from "@/core/db/schema/auth"
import {
  conversationReadState,
  directConversation,
  groupConversation,
  groupMembership,
  message
} from "@/core/db/schema/messaging"
import type { Delivery } from "@/core/realtime/delivery-access"
import { queueActivity } from "@/core/realtime/outbox"
import { decryptMessageText } from "../model/message-text"
import { messageSnippet } from "./message-snippet"

async function activeConversationUsers(database: Database, conversationId: string) {
  return database
    .select({ id: user.id })
    .from(conversationReadState)
    .innerJoin(user, eq(user.id, conversationReadState.userId))
    .leftJoin(directConversation, eq(directConversation.conversationId, conversationReadState.conversationId))
    .leftJoin(
      groupMembership,
      and(eq(groupMembership.conversationId, conversationReadState.conversationId), eq(groupMembership.userId, user.id))
    )
    .where(
      and(
        eq(conversationReadState.conversationId, conversationId),
        or(eq(user.banned, false), isNull(user.banned)),
        or(
          eq(directConversation.firstMemberId, user.id),
          eq(directConversation.secondMemberId, user.id),
          and(eq(groupMembership.userId, user.id), isNull(groupMembership.leftAt))
        )
      )
    )
}

/**
 * Only a newly appended Message calls this, before its transaction commits. The queued rows hold no
 * Message text, so that the encrypted Message stays its only copy: `withMessageText` adds it on delivery.
 */
export async function queueMessageActivity(
  tx: Transaction,
  input: {
    conversationId: string
    authorUserId: string
    sequence: number
  }
) {
  if (!getEnv().REDIS_URL) return
  const members = await activeConversationUsers(tx, input.conversationId)
  const [author] = await tx.select({ name: user.name }).from(user).where(eq(user.id, input.authorUserId))
  const [group] = await tx
    .select({ name: groupConversation.name })
    .from(groupConversation)
    .where(eq(groupConversation.conversationId, input.conversationId))
  const sender: ActivityToastText = author?.name || { key: "newMessage" }
  const others = members.filter(({ id }) => id !== input.authorUserId).map(({ id }) => id)
  await queueActivity(
    tx,
    others,
    {
      kind: "message.created",
      conversationId: input.conversationId,
      sequence: input.sequence,
      toast: {
        title: group?.name ? { key: "groupMessage", values: { sender, conversation: group.name } } : sender
      }
    },
    { title: author?.name, href: conversationPath(input.conversationId) }
  )
  await queueActivity(tx, [input.authorUserId], { kind: "unread.changed" })
}

/** Adds a Message's text to its delivery for the toast and the push notification. Never save the result. */
export async function withMessageText(database: Database, delivery: Delivery): Promise<Delivery> {
  const { kind, conversationId, sequence, toast } = delivery.change
  if (kind !== "message.created" || !conversationId || !sequence || !toast) return delivery
  const [stored] = await database
    .select({ text: message.text })
    .from(message)
    .where(and(eq(message.conversationId, conversationId), eq(message.sequence, sequence)))
  if (!stored) return delivery
  const text = decryptMessageText({ conversationId, sequence }, stored.text)
  const parts = messageParts(text)
  if (parts.some((part) => part.member || (part.href && internalPage(part.href, getEnv().APP_ORIGIN)))) {
    const mentioned = parts.some((part) => part.member === delivery.userId)
    const locale = (await getUserPreferences(database, delivery.userId)).locale ?? defaultLocale
    const body = mentioned
      ? mentionNotice[locale]
      : { sv: "Nytt meddelande", en: "New message", de: "Neue Nachricht" }[locale]
    return { ...delivery, body, change: { ...delivery.change, toast: { ...toast, description: body } } }
  }
  return {
    ...delivery,
    body: [...text].slice(0, 400).join(""),
    change: { ...delivery.change, toast: { ...toast, description: messageSnippet(text) } }
  }
}

/** Current members receive group changes; the departing User gets only a personal invalidation. */
export async function queueConversationActivity(tx: Transaction, conversationId: string, departedUserId?: string) {
  if (!getEnv().REDIS_URL) return
  const members = await activeConversationUsers(tx, conversationId)
  await queueActivity(
    tx,
    members.map(({ id }) => id),
    { kind: "conversation.changed", conversationId }
  )
  if (departedUserId) await queueActivity(tx, [departedUserId], { kind: "unread.changed" })
}

/** Rechecks current authority at stream delivery, acknowledgement, and push dispatch. */
export async function canReceiveConversationActivity(database: Database, userId: string, conversationId: string) {
  const members = await activeConversationUsers(database, conversationId)
  return members.some(({ id }) => id === userId)
}

/** Signed rendered-history acknowledgement, distinct from transport receipt. */
export async function acknowledgeConversationActivity(
  tx: Transaction,
  userId: string,
  conversationId: string,
  sequence: number
) {
  if (!getEnv().REDIS_URL) return
  await tx
    .update(activityDelivery)
    .set({ acknowledgedAt: new Date() })
    .where(
      and(
        eq(activityDelivery.userId, userId),
        sql`${activityDelivery.change}->>'kind' = 'message.created'`,
        sql`${activityDelivery.change}->>'conversationId' = ${conversationId}`,
        sql`(${activityDelivery.change}->>'sequence')::integer <= ${sequence}`,
        isNull(activityDelivery.acknowledgedAt)
      )
    )
}

/** Whether the existing authoritative cursor makes a Message notification unnecessary. */
export async function hasOpenedMessage(database: Database, userId: string, conversationId: string, sequence: number) {
  const [state] = await database
    .select({ sequence: conversationReadState.lastReadSequence })
    .from(conversationReadState)
    .where(and(eq(conversationReadState.userId, userId), eq(conversationReadState.conversationId, conversationId)))
  return Boolean(state && state.sequence >= sequence)
}
