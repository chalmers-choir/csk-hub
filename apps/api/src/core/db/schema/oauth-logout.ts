import { index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core"

// These identifiers must survive session/user deletion until logout delivery or the retention deadline.
export const oauthLoginBinding = pgTable(
  "oauth_login_binding",
  {
    clientId: text("client_id").notNull(),
    userId: text("user_id").notNull(),
    sessionId: text("session_id").notNull(),
    seenAt: timestamp("seen_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    primaryKey({ columns: [table.clientId, table.userId, table.sessionId] }),
    index("oauth_login_binding_user_idx").on(table.userId),
    index("oauth_login_binding_session_idx").on(table.sessionId)
  ]
)

export const oauthClaimSnapshot = pgTable(
  "oauth_claim_snapshot",
  {
    clientId: text("client_id").notNull(),
    userId: text("user_id").notNull(),
    fingerprint: text("fingerprint").notNull()
  },
  (table) => [primaryKey({ columns: [table.clientId, table.userId] })]
)

export const oauthLogoutDelivery = pgTable(
  "oauth_logout_delivery",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clientId: text("client_id").notNull(),
    userId: text("user_id").notNull(),
    sessionId: text("session_id"),
    eventAt: timestamp("event_at", { withTimezone: true }).defaultNow().notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
    attempts: integer("attempts").default(0).notNull(),
    failedAt: timestamp("failed_at", { withTimezone: true })
  },
  (table) => [index("oauth_logout_delivery_due_idx").on(table.failedAt, table.nextAttemptAt)]
)
