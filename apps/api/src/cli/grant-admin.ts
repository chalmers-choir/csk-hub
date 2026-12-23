import { ADMIN_ROLE, parseRoles } from "@csk-hub/shared/shared/roles"
import { eq, sql } from "drizzle-orm"
import type { Db } from "@/core/db/client"
import { user } from "@/core/db/schema/auth"

/**
 * Shipped in the release image since it requires an existing user (real password and/or
 * 2FA/passkey). Returns the exit code rather than exiting, so the interactive menu can stay open.
 */
export async function grantAdmin(database: Db, email: string, host: string): Promise<number> {
  const [found] = await database
    .select({ id: user.id, role: user.role, banned: user.banned })
    .from(user)
    .where(eq(sql`lower(${user.email})`, email.toLowerCase()))

  if (!found) {
    console.error(`✖ No user with email ${email} on ${host}.`)
    return 1
  }

  const roles = parseRoles(found.role)

  if (roles.includes(ADMIN_ROLE)) {
    console.log(`${email} is already an admin.`)
  } else {
    await database
      .update(user)
      .set({ role: [...roles, ADMIN_ROLE].join(","), updatedAt: sql`now()` })
      .where(eq(user.id, found.id))
    console.log(`Granted admin to ${email} on ${host}.`)
  }

  if (found.banned) console.error(`⚠  ${email} is deactivated and cannot sign in until reactivated.`)

  return 0
}
