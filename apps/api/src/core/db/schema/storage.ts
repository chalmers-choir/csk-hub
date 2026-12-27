import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core"

// Work survives deletion of the entity that referenced it. A null deadline marks a published object.
export const storedObject = pgTable("stored_object", {
  version: uuid("version").primaryKey(),
  key: text("key").notNull().unique(),
  digest: text("digest").notNull(),
  retireAt: timestamp("retire_at", { withTimezone: true })
})
