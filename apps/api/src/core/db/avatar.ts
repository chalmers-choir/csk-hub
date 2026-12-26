import { and, eq, isNull, sql } from "drizzle-orm"
import type { Transaction } from "./index"
import { avatarObject } from "./schema/avatar"

export async function retireAvatar(tx: Transaction, owner: string) {
  await tx
    .update(avatarObject)
    .set({ retireAt: sql`now()+interval '30 days'` })
    .where(and(eq(avatarObject.owner, owner), isNull(avatarObject.retireAt)))
}
