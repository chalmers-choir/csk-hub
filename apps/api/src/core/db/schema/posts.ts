import { locales } from "@csk-hub/shared/core/i18n/locales"
import type { PastGroupType } from "@csk-hub/shared/core/org-structure"
import { ACTIVE_ONLY, type MembershipSelection, NOBODY_ELSE, type Visibility } from "@csk-hub/shared/shared/visibility"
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
import { voiceDivision } from "./voice"

/** Drizzle has no built-in for Postgres's full-text type. Read only, never written by the app. */
const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector"
  }
})

export const postLocale = pgEnum("post_locale", locales)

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
    // The deferred foreign key to post_content is added by 20270102122608_localize-post-content/migration.sql.
    originalLocale: postLocale("original_locale").notNull(),
    // A Post outlives its author: Erasing a User drops the attribution and keeps the announcement.
    // Null therefore means "author erased"; every insert sets it.
    authorId: text("author_id").references(() => user.id, { onDelete: "set null" }),
    publisherGroupId: uuid("publisher_group_id").references(() => group.id, { onDelete: "restrict" }),
    // Every edit that sets `editedAt` on a Group's Post records its editor, and a personal Post never does.
    // A Group's edited Post without an editor is therefore one whose editor was erased.
    lastEditorId: text("last_editor_id").references(() => user.id, { onDelete: "set null" }),
    // Preserved through recall: the publisher is fixed from the first publication on.
    firstPublishedAt: timestamp("first_published_at", { withTimezone: true }),
    // The defaults reach the fewest: active members in the audience, and nobody else.
    audienceMembership: jsonb("audience_membership").$type<MembershipSelection>().default(ACTIVE_ONLY).notNull(),
    visibility: jsonb("visibility").$type<Visibility>().default(NOBODY_ELSE).notNull(),
    // No database default: a forgotten audience would address all of CSK.
    audienceAll: boolean("audience_all").notNull(),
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
    check("post_pinned_check", sql`${table.pinnedAt} is null or ${table.status} = 'Published'`),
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

export const postContent = pgTable(
  "post_content",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    locale: postLocale("locale").notNull(),
    title: text("title").notNull(),
    body: jsonb("body").$type<JSONContent>().notNull(),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`to_tsvector(case "locale" when 'sv' then 'swedish'::regconfig when 'en' then 'english'::regconfig when 'de' then 'german'::regconfig end, "title") || to_tsvector(case "locale" when 'sv' then 'swedish'::regconfig when 'en' then 'english'::regconfig when 'de' then 'german'::regconfig end, jsonb_path_query_array("body", 'strict $.**.text')::text)`
    )
  },
  (table) => [
    primaryKey({ columns: [table.postId, table.locale] }),
    index("post_content_search_idx").using("gin", table.searchVector)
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
    voiceCapability: voiceDivision("voice_capability"),
    // Every committee of the type that is over, in place of a Group. The sitting one only joins them when asked to.
    pastGroupType: groupType("past_group_type").$type<PastGroupType>(),
    includesSitting: boolean("includes_sitting").default(false).notNull()
  },
  (table) => [
    unique("post_target_unique")
      .on(table.postId, table.groupId, table.voiceCapability, table.pastGroupType, table.includesSitting)
      .nullsNotDistinct(),
    index("post_target_group_idx").on(table.groupId),
    check(
      "post_target_one_criterion_check",
      sql`num_nonnulls(${table.groupId}, ${table.voiceCapability}, ${table.pastGroupType}) = 1`
    ),
    check("post_target_includes_sitting_check", sql`${table.pastGroupType} IS NOT NULL OR NOT ${table.includesSitting}`)
  ]
)

/** What a Target says, for reading it. */
export const postTargetColumns = {
  groupId: postTarget.groupId,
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
