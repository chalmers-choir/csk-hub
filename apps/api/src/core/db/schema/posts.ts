import type { PastGroupType } from "@csk-hub/shared/core/org-structure"
import type { MembershipSelection, Visibility } from "@csk-hub/shared/shared/visibility"
import type { JSONContent } from "@tiptap/core"
import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid
} from "drizzle-orm/pg-core"
import { user } from "./auth"
import { group, groupType } from "./org-structure"
import { voiceDivision, voiceFamily } from "./voice"

/** Drizzle has no built-in for Postgres's full-text type. Read only, never written by the app. */
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector"
  }
})

/**
 * A Draft is its author's alone, whether it was never published or is a personal Post that was recalled.
 * Recalled is a Group's Post, shared with whoever manages that Group's Posts.
 */
export const postStatus = pgEnum("post_status", ["Draft", "Published", "Recalled", "Discarded"])

export const post = pgTable(
  "post",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    status: postStatus("status").default("Draft").notNull(),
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
    // Every edit that sets `editedAt` on a Group's Post records its editor, and a personal Post never does.
    // A Group's edited Post without an editor is therefore one whose editor was erased.
    lastEditorId: text("last_editor_id").references(() => user.id, { onDelete: "set null" }),
    // Preserved through recall: the publisher is fixed from the first publication on.
    firstPublishedAt: timestamp("first_published_at", { withTimezone: true }),
    // Null on Posts from before the choice, which keep their original rules for access and notifications.
    audienceMembership: jsonb("audience_membership").$type<MembershipSelection>(),
    // Null preserves the original target-based visibility of existing posts.
    visibility: jsonb("visibility").$type<Visibility>(),
    // No database default: a forgotten audience would address all of CSK.
    audienceAll: boolean("audience_all").notNull(),
    // Everyone in CSK leaves out Former members unless the author includes them.
    includeFormer: boolean("include_former").default(false).notNull(),
    revision: integer("revision").default(0).notNull(),
    // The current publication, so recalling clears it. Stored with a zone so the instant does not depend
    // on the server's time zone.
    publishedAt: timestamp("published_at", { withTimezone: true }),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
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
    check("post_pinned_check", sql`${table.pinnedAt} is null or ${table.status} = 'Published'`),
    check("post_include_former_check", sql`${table.audienceAll} or not ${table.includeFormer}`),
    check("post_published_check", sql`(${table.status} = 'Published') = (${table.publishedAt} is not null)`),
    check("post_discarded_check", sql`(${table.status} = 'Discarded') = (${table.discardedAt} is not null)`),
    check("post_first_published_check", sql`${table.status} <> 'Published' or ${table.firstPublishedAt} is not null`),
    // Keeps a Group's recalled Post from becoming one person's Draft, or from being discarded.
    check(
      "post_recalled_check",
      sql`${table.status} = 'Published' or (${table.status} = 'Recalled') = (${table.publisherGroupId} is not null and ${table.firstPublishedAt} is not null)`
    )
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
    voiceCapability: voiceDivision("voice_capability"),
    // Every committee of the type that is over, in place of a Group. The sitting one only joins them when asked to.
    pastGroupType: groupType("past_group_type").$type<PastGroupType>(),
    includesSitting: boolean("includes_sitting").default(false).notNull()
  },
  (table) => [
    unique("post_target_unique")
      .on(
        table.postId,
        table.groupId,
        table.voiceFamily,
        table.voiceCapability,
        table.pastGroupType,
        table.includesSitting
      )
      .nullsNotDistinct(),
    index("post_target_group_idx").on(table.groupId),
    check(
      "post_target_not_empty_check",
      sql`${table.groupId} IS NOT NULL OR ${table.voiceFamily} IS NOT NULL OR ${table.voiceCapability} IS NOT NULL OR ${table.pastGroupType} IS NOT NULL`
    ),
    check("post_target_voice_criterion_check", sql`${table.voiceFamily} IS NULL OR ${table.voiceCapability} IS NULL`),
    check(
      "post_target_past_groups_check",
      sql`CASE WHEN ${table.pastGroupType} IS NULL THEN NOT ${table.includesSitting}
        ELSE num_nonnulls(${table.groupId}, ${table.voiceFamily}, ${table.voiceCapability}) = 0 END`
    )
  ]
)

/** What a Target says, for reading it. */
export const postTargetColumns = {
  groupId: postTarget.groupId,
  voiceFamily: postTarget.voiceFamily,
  voiceCapability: postTarget.voiceCapability,
  pastGroupType: postTarget.pastGroupType,
  includesSitting: postTarget.includesSitting
}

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
