import { and, eq, inArray, like, or, sql } from "drizzle-orm"
import type { Transaction } from "@/core/db"
import { verification } from "@/core/db/schema/auth"

/** Better Auth binds reset links to the User ID, but invitations and OTPs to an email address.
 * Remove outstanding proofs in the correction's transaction so neither address inherits them.
 */
export async function clearEmailVerificationRecords(tx: Transaction, userId: string, addresses: string[]) {
  await tx.delete(verification).where(
    or(
      and(like(verification.identifier, "reset-password:%"), eq(verification.value, userId)),
      inArray(
        verification.identifier,
        // Include password-reset OTPs left over from before that route was disabled.
        addresses.flatMap((email) => [`email-verification-otp-${email}`, `forget-password-otp-${email}`])
      ),
      and(
        like(verification.identifier, "magic-link:%"),
        or(...addresses.map((email) => sql`strpos(${verification.value}, ${`"email":${JSON.stringify(email)}`}) > 0`))
      )
    )
  )
}
