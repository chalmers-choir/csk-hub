import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core"

// No foreign key: work must survive erasure. A null deadline marks a published version.
export const avatarObject = pgTable("avatar_object", {
  version: uuid("version").primaryKey(),
  owner: text("owner").notNull(),
  digest: text("digest").notNull(),
  retireAt: timestamp("retire_at", { withTimezone: true })
})
