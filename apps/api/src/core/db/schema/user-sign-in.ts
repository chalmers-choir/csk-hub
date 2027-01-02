import { pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { user } from "./auth"

/** A User without a row has never signed in. Without a time, they had an account before Hub recorded sign-ins. */
export const userSignIn = pgTable("user_sign_in", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  lastSignedInAt: timestamp("last_signed_in_at", { withTimezone: true })
})
