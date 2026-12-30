import { sql } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import { memberAvatar } from "@/core/db/schema/member-avatar"

/** Projected by member reads with a left join to memberAvatar; null when no file is attached. */
export const memberAvatarUrl = sql<string | null>`
  '/api/v1/members/' || ${user.id} || '/avatar/' || ${memberAvatar.fileId}
`
