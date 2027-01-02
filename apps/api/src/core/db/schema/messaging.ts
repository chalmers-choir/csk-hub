import type { Reaction } from "@csk-hub/shared/shared/reactions"
import { sql } from "drizzle-orm"
import {
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core"
import { user } from "./auth"

export const conversationKind = pgEnum("conversation_kind", ["direct", "group"])

export const conversation = pgTable("conversation", {
  id: uuid("id").defaultRandom().primaryKey(),
  kind: conversationKind("kind").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  // Allocated while the conversation row is locked so message sequences remain contiguous.
  nextMessageSequence: integer("next_message_sequence").default(1).notNull()
})

export const directConversation = pgTable(
  "direct_conversation",
  {
    conversationId: uuid("conversation_id")
      .primaryKey()
      .references(() => conversation.id, { onDelete: "cascade" }),
    firstMemberId: text("first_member_id").references(() => user.id, { onDelete: "set null" }),
    secondMemberId: text("second_member_id").references(() => user.id, { onDelete: "set null" })
  },
  (table) => [
    uniqueIndex("directConversation_member_pair_unique").on(table.firstMemberId, table.secondMemberId),
    // Better Auth IDs use ASCII characters, whose code-unit order matches PostgreSQL's C collation.
    check(
      "directConversation_member_pair_order_check",
      sql`${table.firstMemberId} COLLATE "C" < ${table.secondMemberId} COLLATE "C"`
    )
  ]
)

export const groupConversation = pgTable(
  "group_conversation",
  {
    conversationId: uuid("conversation_id")
      .primaryKey()
      .references(() => conversation.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    // Null for legacy groups; the original intent remains stable across rename and membership changes.
    creationIdempotencyKey: text("creation_idempotency_key"),
    creationPayloadHash: text("creation_payload_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    check("groupConversation_name_not_blank_check", sql`length(btrim(${table.name})) > 0`),
    uniqueIndex("groupConversation_creator_creation_key_unique").on(
      table.createdByUserId,
      table.creationIdempotencyKey
    ),
    check(
      "groupConversation_creation_intent_check",
      sql`(${table.creationIdempotencyKey} IS NULL AND ${table.creationPayloadHash} IS NULL)
        OR (${table.creationIdempotencyKey} IS NOT NULL AND length(btrim(${table.creationIdempotencyKey})) > 0
          AND ${table.creationPayloadHash} IS NOT NULL)`
    )
  ]
)

export const groupMembership = pgTable(
  "group_membership",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => groupConversation.conversationId, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    // Null while active; the sequence visible after a member leaves.
    historyVisibleThroughSequence: integer("history_visible_through_sequence")
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.userId] }),
    index("groupMembership_userId_idx").on(table.userId),
    check(
      "groupMembership_departure_visibility_check",
      sql`(${table.leftAt} IS NULL) = (${table.historyVisibleThroughSequence} IS NULL)`
    ),
    check(
      "groupMembership_history_visible_through_sequence_check",
      sql`${table.historyVisibleThroughSequence} IS NULL OR ${table.historyVisibleThroughSequence} >= 0`
    )
  ]
)

export const conversationReadState = pgTable(
  // Authorization belongs to the conversation kind's membership model.
  "conversation_read_state",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastReadSequence: integer("last_read_sequence").default(0).notNull()
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.userId] }),
    check("conversationReadState_last_read_sequence_check", sql`${table.lastReadSequence} >= 0`)
  ]
)

export const message = pgTable(
  "message",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    replyToSequence: integer("reply_to_sequence"),
    sequence: integer("sequence").notNull(),
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    // Encrypted. Read and write it through the Messaging feature's `message-text.ts`.
    text: text("text").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("message_conversation_sequence_unique").on(table.conversationId, table.sequence),
    uniqueIndex("message_author_idempotency_key_unique").on(table.authorUserId, table.idempotencyKey),
    index("message_conversation_sent_at_idx").on(table.conversationId, table.sentAt),
    foreignKey({
      columns: [table.conversationId, table.replyToSequence],
      foreignColumns: [table.conversationId, table.sequence],
      name: "message_reply_to_original"
    }),
    check("message_reply_precedes_check", sql`${table.replyToSequence} < ${table.sequence}`),
    check("message_sequence_check", sql`${table.sequence} > 0`),
    check("message_text_encrypted_check", sql`${table.text} LIKE 'v1.%'`)
  ]
)

export const messageReaction = pgTable(
  "message_reaction",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    emoji: text("emoji").$type<Reaction>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.userId] }),
    index("message_reaction_user_idx").on(table.userId)
  ]
)
