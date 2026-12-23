import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"

/**
 * The roles the Utantill access claim group releases for a User: editing for active Admins only.
 * Empty when the User does not qualify, so the caller releases nothing rather than an empty list.
 */
export async function utantillAccessRoles(database: Database, userId: string): Promise<string[]> {
  const [actor] = await database.select({ role: user.role, banned: user.banned }).from(user).where(eq(user.id, userId))
  if (!actor || actor.banned) return []
  return hasAdminRole(actor.role) ? ["utantill-admin"] : []
}
