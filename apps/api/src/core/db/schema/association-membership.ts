import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core"
import { user } from "./auth"

export const associationStatus = pgEnum("association_status", ASSOCIATION_STATUS_VALUES)

/**
 * A User's relationship with CSK, apart from Hub access and Group Memberships. A User without a row
 * has no Association membership, such as an external Dirigent or an account awaiting classification.
 * Every write goes through the user-management feature.
 */
export const associationMembership = pgTable("association_membership", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  status: associationStatus("status").notNull(),
  changedAt: timestamp("changed_at", { withTimezone: true }).defaultNow().notNull(),
  changedBy: text("changed_by").references(() => user.id, { onDelete: "set null" })
})
