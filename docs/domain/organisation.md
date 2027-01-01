# Organisation

How Hub models CSK's Groups, who belongs to them, and who holds which Position. Terms are in the
[glossary](glossary.md#groups). The fixed list of Groups and Positions is code:
[`catalogue.ts`](../../packages/shared/src/core/org-structure/catalogue.ts).

## How it fits together

```mermaid
erDiagram
    GROUP ||--o| CHOIR : extends
    GROUP ||--o| SECTION : extends
    CHOIR |o..o{ GROUP : scopes
    GROUP ||..o{ DIRECT_MEMBERSHIP : has
    USER ||..o{ DIRECT_MEMBERSHIP : participates
    CHOIR ||..o{ CHOIR_PLACEMENT : has
    USER ||..o{ CHOIR_PLACEMENT : belongs_through
    CHOIR_PLACEMENT ||--o{ VOICE_PERIOD : divided_into
    SECTION ||..o{ VOICE_PERIOD : sung_in
    GROUP ||..o{ POSITION_APPOINTMENT : gives_context
    USER ||..o{ POSITION_APPOINTMENT : holds
    USER ||--o{ VOICE_CAPABILITY : declares
```

- A **Group** is CSK-wide or belongs directly to one Choir. An annual Group is a separate Group for each
  Organisational year; other Groups continue until they are archived.
- A **Choir placement** is one person's period in one Choir. Its **Voice periods** say what they sang from
  which date, and so in which Section. A Voice period has no end of its own: it lasts until the next one, or as
  long as the placement. Nobody can therefore be in a Section without being in its Choir, or in two at once.
- A **direct Membership** records any other participation in its own right, such as a Helper's.
- A **Position appointment** records one person's tenure in one Position, in the Group that gives it
  its context. The catalogue says which Memberships it brings. Those are **worked out, never stored**,
  so a handover is one change even when it affects several rosters.
- Someone's **effective Membership** is all of these combined. Rosters, audiences and profiles use it. Adding
  up the kinds yourself misses Groups or counts people twice.

The catalogue's rules also apply to past appointments. A rule without years applies to every year, so **editing
one in place changes history**. To change a rule and keep earlier years as they were, give it a first or last
year; see [changing a rule from a given year](../architecture/data-storage.md#changing-a-rule-from-a-given-year).

## Examples

**One Board appointment, two Memberships.** Anna holds Första konsertmästare in Board 26/27 from
1 July 2026 to 1 July 2027. Her one appointment makes her a member of that Board and of that year's
Konsertmästeri for the same dates. Ending it ends both.

**Three Choir appointments, one committee.** Sara, Nils and Eva are Konsertmästare in KK, MK and DK.
Each appointment brings Membership in the same year's Konsertmästeri, whose roster shows all three
beside Anna. Ending Sara's appointment leaves her in KK and her Section.

**Different tenures in a continuing Group.** Olof is Stämförälder in KKB and Erik is Sekreterare on the
Board, and both are therefore in Föräldramötet. Olof's appointment can continue across July, while
Erik's ends with the Board's year. Someone holding both is listed once, with both appointments.

**Helper, handover and renewal.** Cecilia is a Helper in Sexmästeriet. When she becomes the Board's
Sexmästare, her Helper period ends the day the appointment begins. If David takes over in January, her
tenure stays in history. For David to continue next year takes a new appointment in the next Board.

## Rules

### Memberships

- Someone's periods in one Group never overlap.
- A singer has at most one Section in each Choir at a time, and a placement in the Choir that covers it. A
  placement may have no Voice, from its start or in between.
- Section and gig-group Memberships have a Voice division, and Helpers in Rekryteringskommittén a Voice
  family. No other Membership has a Voice. A Section's Voice contains its singers' Voices.
- Joining a gig group or Rekryteringskommittén, or changing Voice there, takes a matching Voice
  capability or a current Section Voice. That is checked only then.
- An archived Group keeps its history, and past periods can still be recorded or corrected in it.
  Archiving a Choir archives its Sections. Annual Groups end with their year and aren't archived by hand.
- The book committees, Jubileumskommittéer and Other Groups are appointed when needed. An Admin creates one,
  renames it once its year is known, and archives it when it is done. At most one committee for each book is active, and
  there may be none. Each book has a Group type of its own, so that permissions can follow its committee whatever it is
  called. Every Jubileumskommitté has the same type, and several can be active at once.

### Positions

- A Position has at most one holder in its context at a time, and a person holds at most one Position on
  the same Board. Positions in different contexts can be combined.
- Choir, Section and gig-group Positions take a placement or Membership there for the whole tenure, and leave
  it in place afterwards. A change that would break this is refused, unless the form has named the
  appointments that will end.
- **A Dirigent sings in no Choir during the tenure.** They are in the Choir they lead through a placement without
  a Voice. Appointing a Dirigent, or giving someone a Voice, is refused where the two would overlap. A Voice may
  end the day a tenure begins, and the other way round. Gig groups aren't covered.
- Appointing a Dirigent who isn't in the Choir also places them there. From then on that placement is like any
  other: it stays when the tenure ends or a plan is cancelled, until they leave the Choir or become Former. Only
  a tenure that is already over places them for no longer than it lasted.
- Taking a Position ends a Helper period in the Groups it brings. A Helper period that began within a
  backdated tenure refuses the appointment, so history isn't rewritten silently.
- A Position, and each Membership it brings, can have a first and a last Organisational year, both included. A
  tenure lies within the years of its Position. One that runs on past the years of a Membership it brings keeps
  the Position and has that Membership only until they end.
- A year's pages leave out a Position that the year doesn't have, unless someone held it then.
- Replacing a holder means naming the current one, so one Admin can't undo another's choice unseen.

### Dates and years

- Adding or importing a member takes the term they joined: VT20 counts from 15 January 2020, HT20 from
  15 September. A singer's place begins that day too, or on the day they are added when no term is given.
- Forms take the last day; the database stores the day after as an exclusive end.
- A change made on the day something begins corrects it, instead of leaving a record of one day.
- Only this Organisational year and the next can be set up in advance. The window moves on 1 July.
  Setting up a year creates its Groups and copies no people. The first person planned in a year sets up
  all of its Groups.
- The committees page shows one year at a time and steps over years that nothing is recorded in. This year and the
  next list the book committees, Jubileumskommittéer and Other Groups that are active. A finished year lists those
  that had members then, archived or not.

### Names

- Only Choirs, gig groups and Other Groups store a name. An annual Group is named by its type and year.
- As publisher, organiser or audience, this year's Group goes by its type alone: people post as the Board, not
  as Board 26/27. The year returns once another Board has taken over, and history always shows it.
- A Section is named by its Choir and Voice, such as KKB, which holds both B1 and B2 singers. Renaming
  a Choir renames its Sections and changes nothing else.
- A singer goes by their Choir and own Voice division, such as KKB1, also when the Section is KKB. KKB
  means the Section as a whole, as when it books a rehearsal.

### Voices

A Voice is a family (S, A, T, B) or one of its divisions (S1 to B2). What someone can sing is stored in
divisions. They tick it themselves, and nobody else can change it, with one exception: being placed in a
Section ticks the Voice they sing there.

- They cannot untick a Voice while they are placed to sing it, now or from a later date.
- After they change Voice or leave the Choir it stays ticked, and they may untick it.
- Voice capability Targets on Posts and Events use these ticks, including those added by placements.
- A placement that is already over when it is recorded ticks nothing.

### Leaving CSK

- Marking someone Former ends their Memberships and Position appointments today, removes those that would
  begin today or later, and keeps earlier periods.
- A Former member gets no new place, and a correction can't reopen an old one past today. Periods that are
  already over can still be recorded.
- Returning as Active or Passive restores access but no places.
- Becoming Passive changes no place at all.
- Every status is a period with dates, one at a time. A change ends the current period and begins the next
  today; changed again the same day, it replaces the first change. Nothing is planned ahead.
- Someone whose first status is Active has had it since they joined CSK.
- **Erasure keeps the periods and drops the person.** It first ends what is current, so that no Position
  stays taken by nobody. Nothing ties one period to another, except that a placement keeps its own Voices. What
  is left belongs to no one: it gives no access, can't be corrected, and shows
  only in finished years. See
  [ADR 0021](../adr/0021-erasure-keeps-participation-without-the-person.md). Their
  membership status is deleted with them, past periods included.

### Reminders, not rules

Missing Voices, Choirs and holders are pointed out and never refuse a change. A Deactivated User is left
out of current rosters, counts and pickers, but stays in finished years. One who still holds a Position
is shown with a way to replace them.

## Managing it

The Admin menu shows only the pages the signed-in User is authorized to use. Admins manage the full
organisation. Current organisation or choir Gigmästare (in an active Board or Choir, respectively)
may manage every gig group, including its name, archive, line-up and Gigledare. This does not grant
access to any other organisation or history administration. A Gigledare or membership in Gigmästeriet
alone does not grant gig group management. Rehearsal scheduling is separately available to Board
position holders and conductors (for their own Choir).

| Page | What it manages |
| --- | --- |
| Choirs and voices | Singers only: Sections and Voices, by Choir or as one choir. No Positions. |
| Board | Its Positions, a year at a time. |
| Choir Positions | Each Choir's Positions, the annual ones for this year and next, and Stämföräldrar. |
| Committees | Rosters, with Positions set elsewhere shown read-only, and other CSK-wide Groups. |
| Gig groups | Line-ups by Voice, saved as one refill, and Gigledare. |
| A member's history | One person's past, on their profile: everything above, from their side. |
| Change log | Read-only: who changed any of this, when, and what it said before and after. |

### Correcting history

A member's history is for the past: years before they had an account, or a mistake. Changes from today
belong on the pages above. Every member can read it; Admins edit it.

- A Choir placement is corrected as a whole, with the Voices sung in turn. The Section follows from the
  Voice, so nobody picks one.
- Membership status in CSK is part of the history. Admins may add, correct and delete earlier periods. Of the
  current one only the first day can be corrected: another status also decides places and access, so it is
  given under Users.
- Recording a Position or committee in a year that was never set up sets that year up.
- **Add from plan** adds many records at once from a plan that someone, often an AI assistant, wrote outside
  Hub. Checking it runs the ordinary commands and rolls them back. Approving saves every chosen entry or
  none, and is refused if the history changed since the check. A plan never changes or deletes a record, and
  has no membership status. See
  [member history](../operations/member-history.md).
- Deleting is for a record that should never have existed, and is refused while a Position depends on its
  dates. It can't be undone, but the change log keeps what the record said; see
  [ADR 0018](../adr/0018-admins-may-delete-history.md).

### The change log

Every change to a Group, Membership, appointment or membership status is logged with who made it, and what
the record said before and after. A change and its entry are saved together, or neither is.

- Only Admins can read it, under **Change log** in the Admin menu. Nobody can edit it.
- One action can give several entries, such as a handover that also ends the earlier tenure.
- What someone is called comes from their account, so an entry shows today's name.
- **Erasure deletes what is logged about the person**, and clears them as the one who changed others. What is
  left says that an Admin erased an account, not whose. See
  [ADR 0022](../adr/0022-the-change-log-compares-records-and-is-erased-with-the-person.md).
- It doesn't cover roles, deactivation, two-factor resets, account details or OIDC clients. Those are
  written to the application's log.

## Working in the code

The feature is [`features/org-structure`](../../apps/api/src/features/org-structure) in the API. One
person's side of it, reading and correcting their history, is
[`features/member-history`](../../apps/api/src/features/member-history), which uses org-structure through its
public entrypoints and never the other way round. The catalogue and date rules that both apps use are in
[`core/org-structure`](../../packages/shared/src/core/org-structure) in the shared package, and the Voice
types in [`features/voice/model`](../../packages/shared/src/features/voice/model).

- **Write only through org-structure's commands**, from member history too. They lock per User and then per
  Position, and return a typed violation when a rule refuses. Seeds are the deliberate exception and must
  keep the same rules.
- **Commands log themselves.** `recordChanges` compares what each User had when `lockUser` ran with what they
  have at the end, and likewise for Groups through `trackGroup`. So lock before the first write, pass a new
  route's operation ID to `runCommand`, and add a new kind of record to `change-tracking.ts`.
- **Departure and Association membership status change together**, in one transaction under the same User lock.
  `setAssociationStatus` stores the status alone; `user-management` runs it together with the departure.
- **Read today's status with `currentAssociationOf`.** It joins the one period without an end.
- **A period's `user_id` is null after Erasure.** Join `user` when you read who belongs, so that such a
  period is never taken for somebody's.
- **Read who belongs with `listMembershipsOnDate` or `listMembershipsOfUser`.** They include the
  Memberships a Position grants, which are never stored. Permissions use `getGroupAuthorizationFacts`.
- **`direct_membership` has no Choirs or Sections.** To read everything that is stored about somebody's Groups,
  use `recordedMemberships`, which adds placements and Voice periods as rows of the same shape.
- **Each file is one subject.** `singers.ts`, `appointments.ts`, `direct-membership.ts` and
  `group-management.ts` hold the commands, `roster-commands.ts` combines them for the Admin pages, and
  `choir-placements.ts`, `association-periods.ts` and `history-plan.ts` hold the commands that member history offers, here because
  they share the locks and rules of the others. `membership-rules.ts` and `period-rules.ts` are the rules
  they share, and `read-models/` is every read.
- **Permission is the route's job.** Commands and read models check none; a middleware on
  `/api/v1/organisation` requires `org.manage`.
- **Adding a Group type or Position** starts in `identifiers.ts` and `catalogue.ts`, which the typecheck
  makes you complete. Then change the matching rows in a migration, and the labels in every
  catalogue. Stored codes are kebab-case and don't change with translations.
- Tests use a disposable database and skip without PostgreSQL. A skipped run proves nothing about
  migrations or constraints.
