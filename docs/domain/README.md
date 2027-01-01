# Domain overview

What Hub models, and the few ideas that everything else builds on.

| Topic | Page |
| --- | --- |
| What a word means | [Glossary](glossary.md) |
| Choirs, Sections, committees, Memberships, Positions and Voices | [Organisation](organisation.md) |
| The calendar, audiences, Responses and rehearsal schedules | [Events](events.md) |
| News: who may publish, for whom, and who may read | [Posts](posts.md) |
| Conversations and Messages | [Messaging](messaging.md) |

## The model in short

**CSK is one association with three Choirs**: Manskören (MK), Kammarkören (KK) and Damkören (DK). A
**User** is a person with an account, which an Admin creates by inviting them. Having an account is
separate from belonging to anything. So is their **Association membership**: whether they are an Active,
Passive or Former member of CSK, or none of these, which the Hub remembers with dates.

**Everything people belong to is a Group**: a Choir, one of its Sections, the Board, a committee, a gig
group. People belong through a dated **Membership**. Sections belong to a Choir; nothing nests deeper.

**A Position is a responsibility, not a permission level.** Someone is appointed to a Position, such as
Ordförande or Stämförälder, in one Group and for a period. That one appointment can also make them a
member of other Groups. **Who acts for a Group** depends on its type: any member of a committee, but only
the Stämförälder of a Section. See
[Acting for a Group](../architecture/authorization.md#acting-for-a-group). An **Admin** is something else: a
role on the account.

**Memberships have dates, and the dates decide.** Who may read a Post, who an Event is for and who may
manage it are worked out from Memberships and appointments when they are needed, and never stored as a
list. Periods use Stockholm calendar dates, and include the first day but not the end date.

**The Organisational year runs from 1 July to 30 June.** Most committees are a new Group each year:
Styret 26/27 and Styret 27/28 are two Groups. **Acting is done as the body, and looking back by year:** whoever
is on this year's Board posts as the Board, and the year's Group records who that was.

**Publisher and audience are separate.** A Post or an Event can come from one Group and be meant for
others. Organising an Event for a Choir doesn't make you its audience.

**History is kept.** People are deactivated, Groups archived, Posts recalled and Events cancelled.
Erasure, at a person's request, removes their identity but leaves shared history in place.
