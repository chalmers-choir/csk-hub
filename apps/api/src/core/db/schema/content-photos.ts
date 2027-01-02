import { sql } from "drizzle-orm"
import { check, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core"
import { user } from "./auth"
import { event } from "./events"
import { post } from "./posts"
import { storedFiles } from "./storage"

export const contentPhoto = pgTable(
  "content_photo",
  {
    fileId: uuid("file_id")
      .primaryKey()
      .references(() => storedFiles.liveId),
    uploaderId: text("uploader_id").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    postId: uuid("post_id").references(() => post.id),
    eventId: uuid("event_id").references(() => event.id)
  },
  (table) => [
    check(
      "content_photo_owner_check",
      sql`
      (num_nonnulls(${table.postId}, ${table.eventId}) = 1 AND ${table.expiresAt} IS NULL AND ${table.uploaderId} IS NULL)
      OR (num_nonnulls(${table.postId}, ${table.eventId}) = 0 AND ${table.expiresAt} IS NOT NULL)`
    ),
    index("content_photo_post_idx").on(table.postId),
    index("content_photo_event_idx").on(table.eventId),
    index("content_photo_pending_idx")
      .on(table.uploaderId, table.expiresAt)
      .where(sql`${table.expiresAt} IS NOT NULL`)
  ]
)
