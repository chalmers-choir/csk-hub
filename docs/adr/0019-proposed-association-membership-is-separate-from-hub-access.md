---
status: proposed
---

# Association membership is separate from Hub access

A User's relationship with CSK (Active, Passive, Former, or none for an external account) lives in
its own `association_membership` table, as dated periods, which the project owns, beside the `banned` flag that marks
a Deactivated User. A User without a current period has no Association membership. Leaving CSK and
losing Hub access are separate decisions: a Former member keeps signing in until an Admin
deactivates them, while Active and Passive members cannot be deactivated. Becoming Former ends Group
participation in the same transaction as the status change. Becoming Active or Passive lifts the ban
in that transaction too, writing Better Auth's ban fields directly, not through `unbanUser`.

We chose a separate table over another Better Auth `additionalFields` column so that a domain
concept stays out of the auth library's schema and its `createUser` payload. The cost is a join
wherever the status is shown.

The status is kept as periods, like Memberships and Position appointments, because it is part of a
member's history in CSK and every member may read it there. The period without an end is the status
today, and nothing lies ahead: scheduled departures are out of scope until they are needed. Admins may
correct earlier periods, but a correction never changes the status today, because that also decides
places and access. Erasure deletes the periods with the User.

This ADR is proposed for team discussion and is not an accepted decision until agreed.
