import { bigint, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core"
import type { RecordKind, RecordState } from "@/core/change-log/model"
import { user } from "./auth"
import { group } from "./org-structure"

/**
 * Who changed what: one row per record that a command added, changed or removed, written in the
 * command's own transaction. Erasing a User deletes the rows about them and clears them as the one
 * who made other changes.
 *
 * Hand-written in drizzle/20270101033940_add-change-log/migration.sql: the `change_log_append_only`
 * trigger refuses to change or delete a row, except through the foreign keys.
 */
export const changeLog = pgTable(
  "change_log",
  {
    // Follows the order of writing within a transaction, where `at` is the same for every row.
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
    /** The person who made the change; null once they are erased. */
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    /** The User an Admin was signed in as at the time. */
    actingAsId: text("acting_as_id").references(() => user.id, { onDelete: "set null" }),
    /** Also on the request's log lines. */
    requestId: text("request_id").notNull(),
    /** The API operation, such as `fillPosition`. Each User an import creates is an `inviteUser`. */
    command: text("command").notNull(),
    recordKind: text("record_kind").$type<RecordKind>().notNull(),
    /** Null for a record that Erasure leaves without an identity. */
    recordId: text("record_id"),
    /** Whom the record is about, when it is about a person. */
    subjectUserId: text("subject_user_id").references(() => user.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").references(() => group.id, { onDelete: "set null" }),
    /** Null when the record was added. */
    before: jsonb("before").$type<RecordState>(),
    /** Null when the record was removed. */
    after: jsonb("after").$type<RecordState>()
  },
  (table) => [
    index("change_log_subject_user_id_idx").on(table.subjectUserId, table.id),
    // Erasure looks rows up by these.
    index("change_log_actor_id_idx").on(table.actorId),
    index("change_log_acting_as_id_idx").on(table.actingAsId)
  ]
)
