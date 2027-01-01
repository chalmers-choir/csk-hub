import { eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import type { activityDelivery } from "@/core/db/schema/activity"
import { user } from "@/core/db/schema/auth"
import type { ConnectActivityBroker } from "./broker"

export type Delivery = typeof activityDelivery.$inferSelect

/**
 * Feature checks supplied by app composition, never registered in mutable global state.
 * canDeliver must recheck current access; isAlreadyOpened consults authoritative read
 * state to suppress push; withContent adds text that the feature keeps out of the outbox, once
 * access is checked. All are required so callers cannot silently bypass one.
 */
export type ActivityDeliveryPolicy = {
  canSeeTyping: (database: Database, conversationId: string, sender: string, recipient: string) => Promise<boolean>
  canDeliver: (database: Database, delivery: Delivery) => Promise<boolean>
  isAlreadyOpened: (database: Database, delivery: Delivery) => Promise<boolean>
  withContent: (database: Database, delivery: Delivery) => Promise<Delivery>
}

/** What outbox delivery runs on: the database, the feature checks and the broker it publishes to. */
export type ActivityDeliveryDeps = {
  database: Database
  policy: ActivityDeliveryPolicy
  connectBroker: ConnectActivityBroker
}

/** Rechecks the recipient's account and feature-specific access before exposing activity. */
export async function isDeliveryAllowed(database: Database, policy: ActivityDeliveryPolicy, delivery: Delivery) {
  const [recipient] = await database.select({ banned: user.banned }).from(user).where(eq(user.id, delivery.userId))
  return Boolean(recipient && !recipient.banned && (await policy.canDeliver(database, delivery)))
}
