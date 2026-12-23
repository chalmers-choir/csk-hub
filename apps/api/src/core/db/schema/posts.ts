import type { JSONContent } from "@tiptap/core"
import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid
} from "drizzle-orm/pg-core"
import { user } from "./auth"
import { group } from "./org-structure"
import { voiceDivision, voiceFamily } from "./voice"

/** Drizzle has no built-in for Postgres's full-text type. Read only, never written by the app. */
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector"
  }
})

export const post = pgTable(
  "post",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    title: text("title").notNull(),
    // The editor's own document, not Markdown or HTML. The posts feature decides which nodes it may
    // hold and enforces that before the row is written.
    body: jsonb("body").$type<JSONContent>().notNull(),
    // Derived by Postgres from the text nodes in `body`, so the index cannot fall out of step with them.
    // Built-ins only, so drizzle-kit can generate the column: the jsonpath picks out text nodes in
    // document order, and `to_tsvector` indexes the strings of the array it returns.
    bodySearch: tsvector("body_search").generatedAlwaysAs(
      sql`to_tsvector('swedish', jsonb_path_query_array("body", 'strict $.**.text')::text)`
    ),
    // A Post outlives its author: Erasing a User drops the attribution and keeps the announcement.
    // Null therefore means "author erased"; every insert sets it.
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    publisherGroupId: uuid("publisher_group_id").references(() => group.id, { onDelete: "restrict" }),
    lastEditorId: text("last_editor_id").references(() => user.id, { onDelete: "set null" }),
    // Distinguish legacy edits with no recorded editor from a recorded editor later erased.
    lastEditorRecorded: boolean("last_editor_recorded").default(false).notNull(),
    // Preserved through recall: distinguishes shared recalled Group content from private Drafts.
    firstPublishedAt: timestamp("first_published_at", { withTimezone: true }),
    // Existing Posts addressed all CSK. New compose forms explicitly choose an audience.
    audienceAll: boolean("audience_all").default(true).notNull(),
    revision: integer("revision").default(0).notNull(),
    // Null for private Drafts and shared Recalled Group Posts. Unpublishing clears only this current
    // publication instant; firstPublishedAt preserves the publishing identity. Stored with a zone so the
    // instant does not depend on the server's time zone.
    publishedAt: timestamp("published_at", { withTimezone: true }),
    // Set only when title, body or audience changes after first publication. Unlike `updatedAt`, private
    // Draft saves and publication alone do not set it.
    editedAt: timestamp("edited_at", { withTimezone: true }),
    // A discarded draft is hidden from every view but the row stays: Posts are never deleted. Only a
    // draft can be discarded.
    discardedAt: timestamp("discarded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull()
  },
  (table) => [
    index("post_published_at_idx").on(table.publishedAt.desc()),
    index("post_body_search_idx").using("gin", table.bodySearch),
    // A published Post is the choir's record, so it is unpublished first, never discarded.
    check("post_discarded_draft_check", sql`${table.discardedAt} is null or ${table.publishedAt} is null`)
  ]
)

export const postTarget = pgTable(
  "post_target",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    postId: uuid("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").references(() => group.id, { onDelete: "restrict" }),
    voiceFamily: voiceFamily("voice_family"),
    voiceCapability: voiceDivision("voice_capability")
  },
  (table) => [
    unique("post_target_unique")
      .on(table.postId, table.groupId, table.voiceFamily, table.voiceCapability)
      .nullsNotDistinct(),
    index("post_target_post_idx").on(table.postId),
    index("post_target_group_idx").on(table.groupId),
    check(
      "post_target_not_empty_check",
      sql`${table.groupId} IS NOT NULL OR ${table.voiceFamily} IS NOT NULL OR ${table.voiceCapability} IS NOT NULL`
    ),
    check("post_target_voice_criterion_check", sql`${table.voiceFamily} IS NULL OR ${table.voiceCapability} IS NULL`)
  ]
)

// Private to the User: it answers "what is new to me", never "who has read this".
export const postRead = pgTable(
  "post_read",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.postId] }),
    // The key leads with the User; deleting a Post looks its reads up by Post.
    index("post_read_post_id_idx").on(table.postId)
  ]
)
