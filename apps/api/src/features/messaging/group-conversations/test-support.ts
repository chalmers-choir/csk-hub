import { user } from "@/core/db/schema/auth"
import type { TestDatabase } from "@test/database"
import type { MessagingContext } from "../model/context"
import { createGroupConversation } from "./commands"

/** A creator, two members they start a group with, and someone outside it. */
export async function groupFixture({ db }: TestDatabase) {
  const ids = Array.from({ length: 4 }, () => crypto.randomUUID())
  await db.insert(user).values(ids.map((id) => ({ id, name: id, email: `${id}@example.test` })))
  const [creator, first, second, outsider] = ids as [string, string, string, string]
  const input = { name: "Planning", memberIds: [first, second], idempotencyKey: crypto.randomUUID() as string }

  function as(userId: string): MessagingContext {
    return { database: db, authorize: async () => ({ userId, isAdmin: false }) }
  }

  function create(changes: Partial<typeof input> = {}, creatorId = creator) {
    return createGroupConversation(as(creatorId), { ...input, ...changes })
  }

  return { creator, first, second, outsider, as, create }
}
