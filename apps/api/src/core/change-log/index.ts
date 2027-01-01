import type { Transaction } from "@/core/db"
import { changeLog } from "@/core/db/schema/change-log"
import type { ChangeOrigin, RecordChange } from "./model"

export { type ChangeAuthor, type ChangeOrigin, RECORD_KINDS, type RecordChange, type RecordState } from "./model"

/** Writes changes to the log in the transaction that makes them, so that neither exists without the other. */
export async function logChanges(tx: Transaction, origin: ChangeOrigin, changes: RecordChange[]) {
  if (changes.length === 0) return
  await tx.insert(changeLog).values(
    changes.map(({ kind, before, after, ...change }) => ({
      ...origin,
      ...change,
      recordKind: kind,
      groupId: after?.groupId ?? before?.groupId,
      before,
      after
    }))
  )
}

/** Access snapshots contain only explicitly selected, normalized nonsecret settings. */
export async function logAccessChange(tx: Transaction, origin: ChangeOrigin, change: RecordChange, force = false) {
  if (force || JSON.stringify(change.before) !== JSON.stringify(change.after)) await logChanges(tx, origin, [change])
}
