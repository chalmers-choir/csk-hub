import { sql } from "drizzle-orm"
import { date, pgTable, text } from "drizzle-orm/pg-core"
import { user } from "./auth"

export const memberDetails = pgTable("member_details", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  joinedAt: date("joined_at").notNull()
})

// New members default to the account creation calendar day; editing stores an independent date.
export const memberJoinedAt = sql<string>`coalesce(${memberDetails.joinedAt}, ((${user.createdAt} at time zone 'UTC') at time zone 'Europe/Stockholm')::date)::text`
