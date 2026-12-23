---
status: proposed
---

# Association membership is separate from Hub access

A User's relationship with CSK (Active, Passive, Former, or none for an external account) lives in
its own `association_membership` table, which the project owns, beside the `banned` flag that marks
a Deactivated User. A missing row means the User has no Association membership. Leaving CSK and
losing Hub access are separate decisions: a Former member keeps signing in until an Admin
deactivates them, while Active and Passive members cannot be deactivated. Becoming Former ends Group
participation in the same transaction as the status change. Becoming Active or Passive lifts the ban
in that transaction too, writing Better Auth's ban fields directly, not through `unbanUser`.

We chose a separate table over another Better Auth `additionalFields` column so that a domain
concept stays out of the auth library's schema and its `createUser` payload. The cost is a join
wherever the status is shown. The table keeps only the current status: scheduled and backdated
departures, and a history of changes, are out of scope until they are needed.

This ADR is proposed for team discussion and is not an accepted decision until agreed.
