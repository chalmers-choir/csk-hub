import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { type AnyColumn, and, eq, isNull, sql } from "drizzle-orm"
import { check, date, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core"
import { user } from "./auth"

export const associationStatus = pgEnum("association_status", ASSOCIATION_STATUS_VALUES)

/**
 * A User's relationship with CSK over time, apart from Hub access and Group Memberships. The period
 * without an end is their status today; a User without one has no Association membership, such as an
 * external Dirigent or an account awaiting classification. No period begins or ends after today.
 * Every write goes through the org-structure feature.
 *
 * Hand-written in drizzle/20270101022649_add-association-membership/migration.sql: a range exclusion keeps a User's periods apart.
 */
export const associationMembership = pgTable(
  "association_membership",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: associationStatus("status").notNull(),
    startDate: date("start_date").notNull(),
    // Exclusive.
    endDate: date("end_date")
  },
  (table) => [
    uniqueIndex("association_membership_current_unique")
      .on(table.userId)
      .where(sql`${table.endDate} IS NULL`),
    check("association_membership_period_check", sql`${table.endDate} IS NULL OR ${table.startDate} < ${table.endDate}`)
  ]
)

/** Joins a User to their Association membership status today; at most one row matches. */
export function currentAssociationOf(userId: AnyColumn) {
  return and(eq(associationMembership.userId, userId), isNull(associationMembership.endDate))
}
