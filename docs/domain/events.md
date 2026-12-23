# Events

The CSK calendar: what happens, who it is for, who answers and who manages it. Terms are in the
[glossary](glossary.md#events).

Hub collects Responses and Registrations today. Attendance has tables but [no workflow yet](#attendance).

## How it fits together

```mermaid
erDiagram
    EVENT_SERIES |o..o{ EVENT : groups
    LOCATION |o..o{ EVENT : hosts
    GROUP |o..o{ EVENT : organises
    EVENT ||..o{ EVENT_TARGET : selects_audience
    GROUP |o..o{ EVENT_TARGET : matches
    EVENT ||..o{ EVENT_DETAIL : displays
    EVENT ||--o| REHEARSAL : extends
    EVENT ||--o| GIG : extends
    EVENT ||--o| SOCIAL_EVENT : extends
    EVENT ||..o{ EVENT_RESPONSE : collects
    USER |o..o{ EVENT_RESPONSE : submits
    ABSENCE_REASON |o..o{ EVENT_RESPONSE : explains
    EVENT ||..o{ EVENT_REGISTRATION : signs_up
    USER |o..o{ EVENT_REGISTRATION : submits
```

- Each Event is one calendar entry with its own lifecycle, Targets and answers. A **Series** only groups
  rehearsals that were created together; it is not a template.
- Rehearsal, Gig and Social have extra fields in a row of their own. Changing the type replaces it and
  drops the old type's fields.
- The **Organiser group** says who may manage the Event and the **Targets** who it is for. Gigmästeriet
  can organise a gig whose Target is the gig group.

## Lifecycle

A new Event is a **Draft**. Publishing makes it visible to its Audience. A Published Event never goes back
to Draft: it is **Cancelled**, stays in the calendar struck through, and can be reinstated. Deleting an
Event also deletes its answers; the form warns first.

An Event without a chosen Participation mode takes its type's default. The mode can't change in a way
that would strand answers already given: leaving Registration mode is refused once anyone has registered, and
otherwise drops its questions.

An all-day Event runs from midnight on its first day to midnight after its last, in Stockholm time. A
Location, Organiser group or Target must be active when it is chosen, but an Event keeps one that is
archived later, so editing an old Event never forces a change.

## The Audience

An Event without Targets is for every active User, with or without a Choir. Otherwise matching **any**
Target is enough, and a Target with both a Group and a Voice family needs both.

Membership counts on the Stockholm date the Event starts, including Membership that comes with a
Position:

- Before the start, a Membership that has already ended no longer gives access.
- From the start on, the Membership on that day keeps giving access, also after someone leaves.

The Audience is computed by `inAudience`, which the calendar, the Event page and Responses share. Use it
rather than writing the rule again.

## Responses

- Only the Audience of a Published Event answers, and only until it starts. After that, what happened is
  Attendance.
- An answer after the respond-by deadline counts and is marked late. Changing an answer replaces it.
- In the strict mode the answer is Yes or No, and a No needs a reason. Otherwise Maybe is allowed and a
  reason is optional.
- Only an active Absence reason can be picked, except the archived one an answer already has.

## Registrations

An Event in Registration mode collects a sign-up form, and can limit its places.

- Only the Audience of a Published Event registers, each person for themselves. **The respond-by deadline is a
  hard one here**: signing up and editing answers close then, or at the start without a deadline.
  Withdrawing stays possible until the start, and is flagged after the deadline.
- Every required question needs a valid answer, even to join the Waitlist.
- **Places go in sign-up order.** A new or returning person joins the back of the queue, and gets a place only when
  nobody waits ahead and there is room.
- **Until the deadline, freed places fill by themselves**, whether from a withdrawal, a raised capacity, a
  later deadline or a reinstated Event. After it, a manager promotes the first in line. Anyone promoted is
  notified; the notification names the Event, never the answers.
- The capacity can't drop below the confirmed places.
- A question that has answers can be relabelled, reordered or made required, but not removed or changed to
  another kind. An option someone chose can't be removed.
- Withdrawing keeps the Registration and its answers. A Cancelled Event keeps its roster but takes no
  changes. An erased User holds no place.

Managers read the roster, download the confirmed Registrations as CSV and promote from the Waitlist.

## Who may do what

Exact rules are in
[`event-policies.ts`](../../apps/api/src/core/authz/event-policies.ts).

| Who | May |
| --- | --- |
| Audience | See the Event once published, and answer or register. |
| Current Position holders in the Organiser group | Manage its Events, Drafts included, if the Group is active and not a Choir. |
| Position holders on an active Board, and a Choir's current Dirigent | [Work with Choir rehearsals](#scheduling-choir-rehearsals). |
| Admins | Manage every Event, including those with a Choir, an archived Group or no organiser. Only they manage Locations and Absence reasons. |

Having created an Event, or being in its Audience, gives no right to manage it. An update is checked
against both the current and the proposed organiser.

### Scheduling Choir rehearsals

A Choir can't manage its own Events, so rehearsals have a grant of their own, at
`/events/manage/rehearsals`:

- **The Board** creates Series of Draft rehearsals, publishes them in bulk, and manages any rehearsal in a
  Series whose only Target is one whole Choir. An update must keep the organiser, type, Series and that
  shape of Target.
- **A current Dirigent** manages individual rehearsals in their own active Choir's Series, where that Choir
  is both the organiser and the only Target. They don't create Series or publish in bulk, and an update
  must keep that scope.

### What others can see

- An Event page someone may not see looks exactly like a missing one. A Draft has no Event page, not even
  for Admins, who use the editor.
- The Event page shows who answered what, by name, to the Audience. On a **Rehearsal** only those who
  manage it see the names.
- A comment or reason is shown only to the person who wrote it, and to Admins in the editor.
- A Registration's answers are for the person who wrote them, Admins and the Event's current managers. The
  Event page shows the viewer only their own status, place in the queue and answers.
- A Gig's external contact is personal data for its organisers. The calendar never reads it.
- Delegated managers pick from names; only Admins also see email addresses.

## Attendance

The tables, constraints and their tests exist, but nothing in the app writes them. These rules were agreed
for when they are built ([the discussion](https://github.com/chalmers-choir/csk-hub/issues/120)):

- Private Response comments and reasons are for the person who wrote them, Admins and current managers.
  Today managers who aren't Admins can't read them.
- Attendance records what happened, whatever was answered before. The person, Admins and managers see it.
  A current Stämförälder may also record it for Rehearsals and Concerts, for people who were in their
  exact Section when the Event started.
- Recording Attendance needs a Published Event and a person in its Audience. Records stay readable after a
  cancellation.

## Working in the code

The feature is [`features/events`](../../apps/api/src/features/events) in the API, with the types and
Stockholm time helpers in [`features/events/model`](../../packages/shared/src/features/events/model) in the
shared package.

- **Write the event tables only through this module.** No test enforces it. `seed-events` is the deliberate
  exception and keeps the rules by hand.
- **Commands check no permissions.** The route does, inside the command's transaction, with the exact
  `event.*` policy and locked facts (`withEventPermission`, `withRehearsalSchedulePermission`).
- **The database checks some rules again**, with triggers for Responses and mode changes. The module checks
  first, so a refusal names the rule; the database's answer only catches races.
- **Every Registration command locks the Event row first**, as does saving the Event form, so the number of
  places it checks still holds when it writes. The capacity and queue order are kept by the commands, not
  the database.
- **Moving a Registration or question between Events** isn't supported. The database checks that an answer
  and its question belong to the same Event only when the answer is written.
- **Adding a violation** means adding it to `EVENT_VIOLATIONS`, its message to every catalogue and its field
  to `ERROR_FIELD`. The typecheck fails until you do.
- **Descriptions are rich text** with a [schema of their own](../../apps/web/src/features/rich-text/README.md),
  narrower than a Post's. Words it can't hold are refused, not dropped.
- **Erasing a User** keeps their answers without identity. A trigger clears the free text.
