---
status: accepted
---

# The change log compares records, and is erased with the person

Hub keeps an append-only table of what organisation commands change: who, when, which operation, and each
record before and after. It is written in the command's own transaction. [ADR 0018](0018-admins-may-delete-history.md)
let Admins delete history without a trace, and accepted that only until there was one.

**Commands don't describe their changes.** Each already locks the Users and Groups it changes, so the log
reads their records at the lock and again at the end, and stores the differences. A command can't forget to
mention a side effect, such as the tenure that a handover ends. Entries hold dates, Positions and Groups, not
table columns, so they stay readable when tables change. Database triggers would also catch writes made
outside the commands, but would store raw rows, and the rules would live where the schema tools can't see them.
The cost is a few extra reads per command, and that a write made before the lock goes unlogged.

**Erasure deletes the entries about the person.** Where they changed something for someone else, the entry stays
without their name. Keeping entries about them under a placeholder would say more about what happened, but
they share a request, a time and record IDs, which would tie together the periods that
[ADR 0021](0021-erasure-keeps-participation-without-the-person.md) left unconnected. One entry says that an
account was erased, and by whom, but not whose.

Entries have no expiry. Only Admins read them, and the database refuses any other change to them.

Access-control commands append to the same log. The snapshot of a Client or API resource selects only its
label, kind, enabled state, redirect destinations without query strings or fragments, scopes and claim
groups. Secret rotation records the operation, never the secret or its hash. Account entries record
roles, active state or administrator-initiated two-factor reset, not account credentials or details.
Native Better Auth administration calls execute using the same configuration with the command's open
database transaction as its adapter; both the native write and audit insertion must commit or roll back.
