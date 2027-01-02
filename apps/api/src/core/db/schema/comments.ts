import type { Reaction } from "@csk-hub/shared/shared/reactions"
import { sql } from "drizzle-orm"
import { type AnyPgColumn, check, index, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core"
import { user } from "./auth"
import { event } from "./events"
import { post } from "./posts"

export const comment = pgTable(
  "comment",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    postId: uuid("post_id").references(() => post.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => event.id, { onDelete: "cascade" }),
    parentCommentId: uuid("parent_comment_id").references((): AnyPgColumn => comment.id, { onDelete: "cascade" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).defaultNow().notNull(),
    editedAt: timestamp("edited_at", { withTimezone: true })
  },
  (t) => [
    check("comment_one_parent", sql`num_nonnulls(${t.postId}, ${t.eventId}) = 1`),
    check("comment_no_self_reply", sql`${t.parentCommentId} <> ${t.id}`),
    check(
      "comment_deleted_root",
      sql`${t.deletedAt} IS NULL OR (${t.parentCommentId} IS NULL AND ${t.authorId} IS NULL AND ${t.text} = '' AND ${t.editedAt} IS NULL)`
    ),
    index("comment_post_idx").on(t.postId, t.parentCommentId, t.createdAt, t.id),
    index("comment_event_idx").on(t.eventId, t.parentCommentId, t.createdAt, t.id),
    index("comment_thread_idx").on(t.parentCommentId, t.createdAt, t.id),
    index("comment_author_idx").on(t.authorId)
  ]
)

export const postReaction = pgTable(
  "post_reaction",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    emoji: text("emoji").$type<Reaction>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.userId, table.emoji] }),
    index("post_reaction_user_idx").on(table.userId)
  ]
)

export const commentReaction = pgTable(
  "comment_reaction",
  {
    commentId: uuid("comment_id")
      .notNull()
      .references(() => comment.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    emoji: text("emoji").$type<Reaction>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    primaryKey({ columns: [table.commentId, table.userId] }),
    index("comment_reaction_user_idx").on(table.userId)
  ]
)
