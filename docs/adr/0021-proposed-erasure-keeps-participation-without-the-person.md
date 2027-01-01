---
status: proposed
---

# Erasure keeps Memberships and appointments without the person

Erasing a User ends their current Memberships and Position appointments that day, removes planned ones
and clears the person from the rest. The Group, Position, dates, Voice and year stay. This matches
what Erasure already does to Posts, Messages, Responses and Attendance, and changes one consequence of
[ADR 0002](0002-soft-deactivation-with-erasure-as-exception.md), where a hard delete also destroyed
the history that references the User.

Deleting the periods left holes in the choir's history: a finished Board lost an office with no sign
that anyone had held it. Nothing ties one erased period to another, so they don't add up to a profile.

The tradeoff is that a Position with one holder a year can still be recognised from other records, such
as minutes. The choir's interest in its own history is the reason to keep it, and the privacy policy says
so. Someone may still ask for a particular record to be removed, which an operator then has to do by hand.

This ADR is proposed for team discussion and is not an accepted decision until agreed.
