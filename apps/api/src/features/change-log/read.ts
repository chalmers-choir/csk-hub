import { and, desc, eq, inArray, lt } from "drizzle-orm"
import type { RecordState } from "@/core/change-log"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { changeLog } from "@/core/db/schema/change-log"
import { listGroupLabelParts } from "@/features/org-structure"

/** One page of the log, newest first. The caller authorizes `changeLog.read`. */
export async function listChanges(
  database: Database,
  { userId, before, limit }: { userId?: string; before?: number; limit: number }
) {
  const rows = await database
    .select()
    .from(changeLog)
    .where(
      and(
        userId === undefined ? undefined : eq(changeLog.subjectUserId, userId),
        before === undefined ? undefined : lt(changeLog.id, before)
      )
    )
    .orderBy(desc(changeLog.id))
    // One row past the page tells whether there is more.
    .limit(limit + 1)
  const page = rows.slice(0, limit)

  const userIds = present(
    page.flatMap(({ actorId, actingAsId, subjectUserId }) => [actorId, actingAsId, subjectUserId])
  )
  const groupIds = present(page.flatMap(({ before, after }) => [before?.groupId, after?.groupId]))
  const [users, groups] = await Promise.all([
    database.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, userIds)),
    listGroupLabelParts(database, groupIds)
  ])
  const people = new Map(users.map((person) => [person.id, person]))
  const person = (id: string | null) => people.get(id ?? "") ?? null
  const state = (stored: RecordState | null) => {
    if (!stored) return null
    const { groupId, ...rest } = stored
    const label = groups.get(groupId ?? "")
    // A Group is called what it was called then; its label otherwise says what it is called now.
    return { ...rest, group: label ? { ...label, name: stored.name ?? label.name } : null }
  }

  return {
    items: page.map((row) => ({
      id: row.id,
      at: row.at,
      kind: row.recordKind,
      command: row.command,
      actor: person(row.actorId),
      actingAs: person(row.actingAsId),
      member: person(row.subjectUserId),
      before: state(row.before),
      after: state(row.after)
    })),
    nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null
  }
}

function present(ids: (string | null | undefined)[]) {
  return [...new Set(ids.filter((id) => id != null))]
}
