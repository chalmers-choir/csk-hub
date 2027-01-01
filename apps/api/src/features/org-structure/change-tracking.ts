import { AsyncLocalStorage } from "node:async_hooks"
import { isDeepStrictEqual } from "node:util"
import { eq, inArray, or } from "drizzle-orm"
import { type ChangeOrigin, logChanges, type RecordChange, type RecordState } from "@/core/change-log"
import type { Database, Transaction } from "@/core/db"
import { group } from "@/core/db/schema/org-structure"
import { listAssociationPeriods } from "./read-models/association-periods"
import { listAppointmentsOfUser, listRecordedMembershipsOfUser } from "./read-models/user-records"

/*
 * Writes what an organisation command did to the change log. Commands don't describe their own
 * changes: they already lock every User and Group they change, so the log compares what those had at
 * the lock with what they have when the command is done. That also finds what a command changes along
 * the way, such as the tenure that a new holder ends.
 */

type TrackedRecord = Pick<RecordChange, "kind" | "recordId" | "subjectUserId"> & { state: RecordState }

type Tracked = { userIds: Set<string>; groupIds: Set<string>; before: TrackedRecord[] }

// Commands nest freely and lock deep inside, so the tracking follows the call instead of every signature.
const tracking = new AsyncLocalStorage<Tracked>()

/** Runs `work` in one transaction and logs every organisation record it adds, changes or removes. */
export function recordChanges<T>(database: Database, origin: ChangeOrigin, work: (tx: Transaction) => Promise<T>) {
  return database.transaction(async (tx) => {
    const tracked: Tracked = { userIds: new Set(), groupIds: new Set(), before: [] }
    const result = await tracking.run(tracked, () => work(tx))

    const after = await recordsOfGroups(tx, [...tracked.groupIds])
    for (const userId of tracked.userIds) after.push(...(await recordsOfUser(tx, userId)))
    await logChanges(tx, origin, differences(tracked.before, after))
    return result
  })
}

/** Call once the User is locked and before changing anything of theirs. */
export async function trackUser(tx: Transaction, userId: string) {
  const tracked = tracking.getStore()
  if (!tracked || tracked.userIds.has(userId)) return
  tracked.userIds.add(userId)
  tracked.before.push(...(await recordsOfUser(tx, userId)))
}

/** Call once the Group is locked and before changing it. Includes a Choir's Sections. */
export async function trackGroup(tx: Transaction, groupId: string) {
  const tracked = tracking.getStore()
  if (!tracked || tracked.groupIds.has(groupId)) return
  const groups = await tx
    .select({ id: group.id })
    .from(group)
    .where(or(eq(group.id, groupId), eq(group.choirId, groupId)))
  const ids = groups.map(({ id }) => id)
  for (const id of ids) tracked.groupIds.add(id)
  tracked.before.push(...(await recordsOfGroups(tx, ids)))
}

export function trackCreatedGroup(groupId: string) {
  tracking.getStore()?.groupIds.add(groupId)
}

function differences(before: TrackedRecord[], after: TrackedRecord[]): RecordChange[] {
  // A record corrected to another person is removed from one and added to the other.
  const keyOf = ({ kind, recordId, subjectUserId }: TrackedRecord) => JSON.stringify([kind, recordId, subjectUserId])
  const old = new Map(before.map((record) => [keyOf(record), record]))
  const now = new Map(after.map((record) => [keyOf(record), record]))
  return [...new Map([...old, ...now])].flatMap(([key, { kind, recordId, subjectUserId }]) => {
    const change = { before: old.get(key)?.state ?? null, after: now.get(key)?.state ?? null }
    return isDeepStrictEqual(change.before, change.after) ? [] : [{ kind, recordId, subjectUserId, ...change }]
  })
}

async function recordsOfUser(tx: Transaction, userId: string): Promise<TrackedRecord[]> {
  // Choirs and Sections too, so an entry reads the same whichever table a Membership is stored in.
  const memberships = await listRecordedMembershipsOfUser(tx, userId)
  const appointments = await listAppointmentsOfUser(tx, userId)
  const association = await listAssociationPeriods(tx, userId)
  return [
    ...memberships.map(({ id, groupId, voice, voiceFamily, startDate, endDate }) => ({
      kind: "membership" as const,
      recordId: id,
      subjectUserId: userId,
      state: { groupId, voice, voiceFamily, startDate, endDate }
    })),
    ...appointments.map(({ id, contextGroupId, positionCode, startDate, endDate }) => ({
      kind: "appointment" as const,
      recordId: id,
      subjectUserId: userId,
      state: { groupId: contextGroupId, positionCode, startDate, endDate }
    })),
    ...association.map(({ id, status, startDate, endDate }) => ({
      kind: "association" as const,
      recordId: id,
      subjectUserId: userId,
      state: { status, startDate, endDate }
    }))
  ]
}

async function recordsOfGroups(tx: Transaction, ids: string[]): Promise<TrackedRecord[]> {
  const rows = await tx
    .select({ id: group.id, name: group.name, active: group.active })
    .from(group)
    .where(inArray(group.id, ids))
  return rows.map(({ id, name, active }) => ({
    kind: "group",
    recordId: id,
    subjectUserId: null,
    state: { groupId: id, name, active }
  }))
}
