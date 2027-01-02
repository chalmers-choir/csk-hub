# Events

The CSK calendar: what happens, who it is for, who answers and who manages it. Terms are in the
[glossary](glossary.md#events).

Hub collects Responses, Registrations and Attendance today.

## How it fits together

```mermaid
erDiagram
    EVENT_SERIES |o..o{ EVENT : groups
    LOCATION |o..o{ EVENT : hosts
    GROUP |o..o{ EVENT : organises
    USER |o..o{ EVENT : organises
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
- The **organiser** is a Group, or the member who created the Event, and says who may manage the Event and the **Targets** who it is for. Gigmästeriet
  can organise a gig whose Target is the gig group.

## Lifecycle

A new Event is a **Draft**. Publishing makes it visible to its Audience. A Published Event never goes back
to Draft: it is **Cancelled**, stays in the calendar struck through, and can be reinstated. Deleting an
Event also deletes its answers, Comments and their Reactions. The form warns first.

Publishing notifies those whom the description mentions with `@`, and a later edit the newly mentioned, if they can see
the Event. Someone mentioned in several Rehearsals that are published together is notified once.

An Event without a chosen Participation mode takes its type's default. The mode can't change in a way
that would strand answers already given: leaving Registration mode is refused once anyone has registered, and
otherwise drops its questions.

An all-day Event runs from midnight on its first day to midnight after its last, in Stockholm time. A
Location, Organiser group or Target must be active when it is chosen, but an Event keeps one that is
archived later, so editing an old Event never forces a change.

An annual Group is only for its own year. The Organiser group must be this year's when it is chosen, also
for an Admin, and stays on the Event afterwards. A Target must be the Group of the year the Event takes place
in: a party in September is for next year's Sexmästeri, even when this year's plans it in May. An earlier year's
Group, or an archived book committee, Jubileumskommitté or Other Group, stands for its **pateter**. An Event can also be for every
past committee of one type, with or without the sitting one. Who may choose pateter is decided
[as for Posts](posts.md#choosing-an-audience), and an Event for a committee or for pateter is private in the same way.

## The Audience

**Audience** sets who the Event is for. Choose all CSK or at least one Target, and the membership statuses
it is for: Active, Passive and Former. A new Event starts with Active only. Only members who match both are
in the Audience. They can see the Event, and are the ones asked to answer. The statuses follow the
[same rules as for Posts](posts.md#membership-statuses), but the status on the Event date decides.

**Preferences** can add viewers under the [same rules as Posts](posts.md#visibility-preferences).
Use the Choir placements and membership status on the Event date. Additional viewers can answer
or register voluntarily. They receive no attendance reminder and do not count as missing a reply.
Managers can see the Event without being expected to answer it.

A rehearsal starts out visible to the Active and Passive members of the whole Choirs it is for, or of all
CSK when it is for all CSK. Rehearsals generated in a Series start the same way, for Active members only.
In the form, the visibility follows the type and audience until someone changes it.

With Targets, matching **any** one is enough. Each names one thing, and all are
[of one kind](posts.md#choosing-an-audience). **Can sing B2** uses the singer's
current capabilities, even for a past Event. Changing a tick can change access. Existing Responses and
Attendance records stay.

Membership counts on the Stockholm date the Event starts, including Membership that comes with a
Position:

- Before the start, a Membership that has already ended no longer gives access.
- From the start on, the Membership on that day keeps giving access, also after someone leaves.

Whether someone is a Former member counts on that date too: whoever leaves CSK keeps the Events for everyone that
started before they left, and loses the coming ones.

`inAudience` computes the Audience, and `isOpenTo` who can see and answer the Event. The calendar, the Event page,
Responses, Registrations and Attendance share them. Use them rather than writing the rules again.

**Removing additional viewers** hides the Event from them at once. Answers they gave stay in the
managers' lists and counts, but they can no longer open the Event to change them. Whoever holds a confirmed place keeps
it, and keeps seeing the Event until they withdraw or a manager takes them off.

## Discussion

Anyone who can open a Published or Cancelled Event can comment and react to Comments, including
those outside the Audience. The discussion follows [the same rules as on a Post](posts.md#discussion)
for authors, deletion and Erasure. Admins and authorized managers of a Group-organised Event moderate it.
Being the creator of a personal Event does not grant moderation over other readers.

Everyone who can see the Event can read the discussion. To send a private message to the organisers,
use the message field in your Response.

## Responses

- Anyone who can see a Published Event as a member answers, and only until it starts. After that, what happened is
  Attendance. Managing an Event isn't enough to answer it.
- The managers' list of who hasn't answered holds only the Audience. Anyone else shows once they answer.
- Everyone in the Audience is expected to answer, whatever their membership status.
- An answer after the respond-by deadline counts and is marked late. Changing an answer replaces it.
- In the strict mode the answer is Yes or No, and a No needs a reason. Otherwise Maybe is allowed and a
  reason is optional.
- Only an active Absence reason can be picked, except the archived one an answer already has.

## Registrations

An Event in Registration mode collects a sign-up form, and can limit its places.

- Anyone who can answer a Published Event registers, each person for themselves. **The respond-by deadline is a
  hard one here**: signing up and editing answers close then, or at the start without a deadline.
  Withdrawing stays possible until the start; the roster marks one made after the current deadline.
- **The standard questions are the same on every form**: food, drinks and a song to sing. The Hub defines their text and
  options in code, in every language, and an organiser can only add, move or remove them.
- **A new sign-up starts from what the User last wrote about food**, never from their drink or song, which vary from
  party to party. Only their own earlier Registrations are read, and nothing is saved until they sign up.
- **Food is one written answer**, with common diets and allergies to pick from. Commas separate its parts, which
  the organisers see counted one by one. Blank means that the person eats everything.
- Every required question needs a valid answer, even to join the Waitlist.
- **Places go in sign-up order**, with no priority for the Audience over others who can see the Event. A new or returning person joins the back of the queue, and gets a place only when
  nobody eligible waits ahead and there is room. If someone can no longer see the Event, such as by becoming a Former
  member, or loses access while waiting, they no longer compete for a place; their answers stay in the roster.
  Confirmed places are not revoked automatically, and a confirmed place keeps the Event open to its holder.
- **Whoever manages the Event can take someone off**, or off the Waitlist, until it starts. It counts as withdrawing:
  the place is freed, and they may sign up again if they can see the Event. They are notified.
- **Until the deadline, freed places fill by themselves**, whether from a withdrawal, a raised capacity, a
  later deadline or a reinstated Event. After it, a manager promotes the first in line. Anyone promoted is
  notified; the notification names the Event, never the answers.
- The capacity can't drop below the confirmed places.
- A question that has answers can be relabelled, reordered or made required, but not removed or changed to
  another kind. An option someone chose can't be removed.
- Withdrawing keeps the Registration and its answers. A Cancelled Event keeps its roster but takes no
  changes. An erased User holds no place.

Managers read the roster, see how many of those with a place gave each answer, download the confirmed Registrations as CSV and promote from the Waitlist.

## Who may do what

Exact rules are in
[`event-policies.ts`](../../apps/api/src/core/authz/event-policies.ts) and
[`attendance-policies.ts`](../../apps/api/src/core/authz/attendance-policies.ts).

| Who | May |
| --- | --- |
| Audience and additional viewers | See the Event once published, and answer or register. |
| Every member | Create everyday Events as **Myself**, and manage those they organise. |
| [Representatives](../architecture/authorization.md#acting-for-a-group) of the Organiser group | Create its everyday Events, and manage all its Events, Drafts included, and those of earlier years' Groups of the same type. |
| The [responsible organisers](#official-events) | Create Events of their official types. |
| Konsertmästare | [Create and manage Concerts](#concerts). |
| Gigmästare | Create and manage Gigs of their Choir, or all Gigs for the organisation’s Gigmästare. |
| Position holders on an active Board, and a Choir's current Dirigent | [Work with Choir rehearsals](#scheduling-choir-rehearsals). |
| Admins | Manage every Event, including those with a Choir, an archived Group or no organiser. Only they manage Locations and Absence reasons. |

Having created an Event for a Group, or being in its Audience, gives no right to manage it. An update is checked
against both the current and the proposed organiser and type.

### Events without a Group

Whoever creates an Event without an Organiser group organises it themselves, and the Event page names them.
They can hand it to a Group they represent, and take that Group off again. Nobody else can take a Group off, as the
Event would then belong to its creator. Once the creator is erased, only Admins manage the Event. An official
Event always belongs to a Group.

### Who an everyday Event can be for

An everyday Event follows [the audience rules for Posts](posts.md#choosing-an-audience), with the organiser as the
publisher. A member can invite all CSK, the Groups they are in and the Sections of their Choir. Whoever acts for a
CSK-wide Group can also invite any whole Choir in its name, and Admins and the sitting Board anyone. What the Event
already has is kept until its organiser changes. The organisers of an official Event choose among all current Groups.

### Official Events

Some types are **official**: only the organisers responsible for them create them, each on a page of its
own under Admin. Admins may act for any otherwise eligible organiser, but cannot override the organiser-type rules.

| Official type | Created by |
| --- | --- |
| Concert | Konsertmästeriet, and [Konsertmästare](#concerts) for a Choir. Not the Board. |
| Gig | Gigmästeriet or a Choir (its Gigmästare, or the organisation’s Gigmästare). Neither Gigledare nor the Board as organiser. |
| Körmöte | The Board |
| Social | Sexmästeriet and the Board. Other Groups hold their parties as Other. |
| Rehearsal for all CSK or a whole Choir | The Board or the Choir (its Dirigent or the Board) |
| Rephelg | A Choir (its Dirigent or the Board) or an Övrig Group |

Bookings, Meetings, Other and smaller Rehearsals, such as a stämrep, are everyday Events, which
every member creates in the ordinary editor.

- **Changing an Event into another official type or changing its organiser** must satisfy the same organiser rules, whether by its type or by
  widening a Rehearsal to a whole Choir.
- **A Group outside the table keeps managing** the official Events it already has, among My Events.
- **The Event page stays the same for everyone.** Only its Edit link differs: it leads to the Admin page
  for those who have it, and to My Events for the rest.
- **An Admin page lists** what its viewer manages of that type. Admins see all of them, but no Drafts of others.

`officialTypeOf` decides whether an Event is official. The API and the web app share it.

### Scheduling Choir rehearsals

Nobody represents a Choir, so its rehearsals have a grant of their own, at
`/admin/rehearsals`:

- **The Board** creates Series of Draft rehearsals, single rehearsals and rephelger on behalf of eligible organisers, publishes Series in
  bulk, and manages any rehearsal or Rephelg whose only Target is one whole Choir. An update must keep the
  organiser, type and that shape of Target.
- **A current Dirigent** creates and manages single rehearsals and rephelger of their own active Choir, where that Choir
  is both the organiser and the only Target. They do not create Series or publish in bulk, and an update
  must keep that scope.

Either grant may narrow who else sees a rehearsal. Neither covers extending its visibility to additional
readers, which takes an Admin or a representative of the organiser. A rehearsal that already is visible to everyone can still be edited through the grant.

### Concerts

- **A Choir's Konsertmästare** creates and manages the Concerts that their own Choir organises.
- **The Första konsertmästare** on the Board creates Concerts for any Choir, and manages every Concert.

Neither may organise other Events for a Choir, or turn a Choir's Concert into something else. All of them are
also members of Konsertmästeriet, and manage whatever it organises.

### What others can see

- An Event page someone may not see looks exactly like a missing one. A Draft has no Event page, not even
  for Admins, who use the editor.
- The Event page shows the names of those who answered Yes to everyone who can see the Event, by Voice when
  a Rehearsal calls one whole Choir. Someone who can see a Rehearsal without being in its Audience doesn't get the
  names. Only those who manage the Event see the other answers.
- A message to the organiser or reason is shown only to the person who wrote it, and to those who manage the Event: its
  organisers and Admins.
- A Registration's answers are only for the person who wrote them and the Event's managers. The Event page
  shows the viewer only their own status, place in the queue and answers.
- A Gig's external contact is personal data for its organisers. The calendar never reads it.
- Delegated managers pick from names; only Admins also see email addresses.

## Attendance

The Attendance workflow uses the existing table. These rules were agreed ([the discussion](https://github.com/chalmers-choir/csk-hub/issues/120)):

- Private messages and reasons in Responses are for the person who wrote them, Admins and current managers.
- Attendance records what happened, whatever was answered before. The person, Admins and managers see it.
  A current Stämförälder may also record it for Rehearsals and Concerts, for people who were in their
  exact Section when the Event started, if the Event is for that Section.
- Recording Attendance needs a Published Event and a person who can see it as a member. The list to record from holds
  the Audience, and others who answered Yes, hold a place or already have a record. Records stay readable after a
  cancellation. Members can report Present or Absent for seven days after the event ends; once
  another authorized person records or corrects attendance, the member cannot overwrite it. Staff may
  record from the start. Only events collecting participation offer attendance; an RSVP never creates
  an attendance record. A missing record means unknown. The upcoming calendar separately prompts
  the member for missing required attendance during the self-report window, using the event-date audience.
- Responses and Attendance show as soon as they are tapped and fall back if the save is refused. The API returns the
  saved record, so a roll call doesn't load the roster again for every member.
- A question that has answers, and an option someone chose, can't be deleted. The check that an answer and
  its question belong to the same Event runs only when the answer is written, so a workflow that moves
  either between Events must keep that true itself.

The normal calendar (including Home) uses the same audience and organising relationships for
Admins as for other members. All Events in Admin includes every Published and Cancelled Event.
The admin-only list does not create personal attendance reminders. Detail and management
authorization is unchanged.

## Working in the code

The feature is [`features/events`](../../apps/api/src/features/events) in the API, with the types and
Stockholm time helpers in [`features/events/model`](../../packages/shared/src/features/events/model) in the
shared package.

- **Write the event tables only through this module.** No test enforces it. `seed-events` is the deliberate
  exception and keeps the rules by hand.
- **Commands check no permissions.** The route does, inside the command's transaction, with the exact
  `event.*` policy (`withEventPermission`, `withRehearsalSchedulePermission`). An edit locks only the Event, so
  two people can't overwrite each other. Reads take no locks (`readEvents`, `readManagedEvent`).
- **The database checks some rules again**, with triggers for Responses and mode changes. The module checks
  first, so a refusal names the rule; the database's answer only catches races.
- **Every Registration command locks the Event row**, as does saving the Event form, so the number of
  places it checks still holds when it writes. The capacity and queue order are kept by the commands, not
  the database.
- **Moving a Registration or question between Events** isn't supported. The database checks that an answer
  and its question belong to the same Event only when the answer is written.
- **Adding a violation** means adding it to `EVENT_VIOLATIONS`, its message to every catalogue and its field
  to `ERROR_FIELD`. The typecheck fails until you do.
- **Descriptions are rich text** with a [schema of their own](../../apps/web/src/features/rich-text/README.md),
  narrower than a Post's. Words it can't hold are refused, not dropped.
- **Erasing a User** keeps their answers without identity. A trigger clears the free text.
