import { and, asc, eq, exists, isNotNull, isNull } from "drizzle-orm"
import type { Database } from "@/core/db"
import { associationMembership, currentAssociationOf } from "@/core/db/schema/association-membership"
import { account, user } from "@/core/db/schema/auth"
import { memberDetails, memberJoinedAt } from "@/core/db/schema/member-details"
import { userSignIn } from "@/core/db/schema/user-sign-in"

/** Every User, by name, with their status. The caller authorizes `user.administer`. */
export async function listUsers(database: Database) {
  return database
    .select({
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      emailVerified: user.emailVerified,
      hasPassword: exists(
        database
          .select({ id: account.id })
          .from(account)
          .where(and(eq(account.userId, user.id), eq(account.providerId, "credential"), isNotNull(account.password)))
      ),
      twoFactorEnabled: user.twoFactorEnabled,
      role: user.role,
      deactivated: user.banned,
      associationStatus: associationMembership.status,
      lastSignedInAt: userSignIn.lastSignedInAt,
      neverSignedIn: isNull(userSignIn.userId).mapWith(Boolean),
      joinedAt: memberJoinedAt
    })
    .from(user)
    .leftJoin(associationMembership, currentAssociationOf(user.id))
    .leftJoin(memberDetails, eq(memberDetails.userId, user.id))
    .leftJoin(userSignIn, eq(userSignIn.userId, user.id))
    .orderBy(asc(user.name), asc(user.email))
}
