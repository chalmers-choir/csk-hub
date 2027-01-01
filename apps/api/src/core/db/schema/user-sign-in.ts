import { pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { user } from "./auth"

export const userSignIn = pgTable("user_sign_in", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  lastSignedInAt: timestamp("last_signed_in_at", { withTimezone: true }).notNull()
})
