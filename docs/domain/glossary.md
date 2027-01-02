# Glossary

The words Hub uses, in code, tests, issues and the interface. *Avoid* lists words that mean something
else here, or that we don't use for this. For how the ideas connect, read the
[domain overview](README.md) first.

[People and Posts](#people-and-posts) · [Groups](#groups) · [Messaging](#messaging) ·
[Events](#events) · [Sign-in and API access](#sign-in-and-api-access)

## People and Posts

**User**:
A person with an account in CSK Hub. Hub access, Association membership and Membership in a
Group are distinct.

**CSK**:
Chalmers Sångkör is the single student association served by the platform. CSK is also the name of the collective choir formed when singers from the association appear together.
_Avoid_: Tenant, configurable organization

**Choir**:
One of CSK's three permanent ensembles: Manskören (MK), Kammarkören (KK), or Damkören (DK). New singers are placed in one of these Choirs; the Choirs usually rehearse separately but may take part in joint activities. A Choir is a Group of its own, always CSK-wide, and its Sections belong to it.
_Avoid_: CSK, temporary project ensemble

**Online**:
A signed-in User who has recently used Hub in a visible tab. This says nothing about their
Association membership or when they signed in.

**Admin**:
A User with additional authority to invite people, change roles, remove Users, and act as
another User.
_Avoid_: Superuser, staff, moderator, board member

**Invite**:
An Admin's act of bringing a specific email address into the Hub. Membership is
obtainable only this way; there is no public sign-up. An Invite creates the User
immediately — it is an action, not a pending object that can be cancelled.
_Avoid_: Registration, sign-up, enrolment

**Association membership**:
A User's relationship with CSK itself, apart from their Hub access, Group Memberships, Position
appointments and permission roles. Its status is Active, Passive or Former. A User may have none,
such as an account awaiting classification. An
Admin changes it explicitly, and the change applies on the day it is made. Every status is kept with
its dates, as part of the member's history. The Hub's copy calls its status "Membership status", where the page makes clear it is not a Group's.
_Avoid_: Membership on its own (which is in a Group), account status

**Active member**:
A current CSK member participating normally. An Invite makes an Active member unless the Admin
chooses otherwise.

**Passive member**:
A current CSK member taking time off. They keep their Choir and Section placements, their access
and what their Groups can see, and may respond to Events; nobody waits for their Response.
_Avoid_: Inactive, on leave

**Former member**:
Someone who has left CSK. Becoming Former ends their current Memberships and Position
appointments that day, cancels planned ones and keeps earlier periods. They keep their Hub access
and Admin role until an Admin changes them separately, and get no new place in a Group until they
are Active or Passive again, though past ones can still be recorded. Returning leaves earlier places
ended. They are marked as Former on their profile, in the directory, on their personal Posts and when
someone writes to them. A Post or Event for everyone in CSK reaches them only when it includes them.
_Avoid_: Deactivated, removed, and alumni except on the Swedish and German tag

**Deactivated User**:
A User whose Hub access an Admin has withdrawn. They cannot sign in or receive Hub
notifications and are hidden from the default User list, but the record survives so that historical
participation remains intact.
Only a Former member or a User without an Association membership can be deactivated; leaving
CSK does not deactivate anyone by itself.
_Avoid_: Inactive, deleted, banned, archived, disabled

**Erasure**:
The permanent destruction of a User's record at their request, under GDPR. Distinct
from becoming a Deactivated User: erasure is irreversible, removes the User's identity
from retained Messages while preserving shared Conversation history. Past Memberships and Position
appointments stay without the person, and a finished year shows them as an erased member. What the Change
log says about them goes.
_Avoid_: Delete, purge, GDPR-delete

**Change log**:
What Admins and gig coordinators changed in the organisation, with who, when, and what each record said
before and after. Read-only, and only for Admins.
_Avoid_: Audit log, which is the application's own log; history, which is what was true about a member

**Post**:
A written announcement a User publishes as themselves or on behalf of a Group. A Post
may target an audience, which restricts who may read it unless its visibility adds others.
_Avoid_: Article, news item, blog post, announcement email

**Comment**:
A plain text contribution to the discussion on a Post or Event. Everyone who can read the
Post or Event can read its Comments. The private message in a Response goes to the organisers.

**Reaction**:
An emoji a User chooses on a Post, Comment or Message. Each User can leave up to six different ones on a Post, and one
on a Comment or Message, and can change or remove them.
Readers see counts and their own choice.

**Draft**:
A Post visible only to its author, either never published or recalled after personal
publication. Drafts are never shared; recalling a Post published on behalf of a Group
produces a Recalled Group Post instead. An author may discard a Draft, removing it from
every view while preserving its record.
_Avoid_: Unpublished post, hidden post, shared draft, deleted draft

**Unpublish**:
To recall a published Post from its audience: a personal Post becomes its author's Draft,
while a Post published on behalf of a Group becomes a Recalled Group Post. Posts are never
deleted.
_Avoid_: Delete, archive, hide, retract

**Recalled Group Post**:
A previously published Group Post withdrawn from its audience but retained for the Group
to revise and republish. Access follows current authority to manage the Group's content,
rather than authorship.
_Avoid_: Draft, shared draft, deleted Post

**News feed**:
The reverse-chronological list of published Posts a User may read. It holds information
published in the Hub; the monthly email remains separate.
_Avoid_: Timeline, wall, dashboard, newsletter

## Groups

**Group**:
A set of people in CSK with Memberships over time: a Choir, a Section, the Board, a
committee, a gig group and so on. Every Group is CSK-wide except Sections, which belong
directly to one Choir; there is no deeper hierarchy. Groups are archived, never deleted.
_Avoid_: Team, role, Conversation

**Voice**:
A line someone sings, at either granularity: a Voice family or a Voice division, such as B
or B1. A Voice belongs to a Section or a singer's participation in a Section or gig group; it
is never a group of people.
_Avoid_: Stämma (as a group), part

**Voice family**:
S, A, T or B: a whole Voice in an undivided setting, as B in SATB. The family of a division
is the letter before its number (B1 → B).
_Avoid_: Part, Section

**Voice division**:
S1, S2, A1, A2, T1, T2, B1 or B2: a Voice when its family splits, as B1 in TTBB. A singer's
Voice in a Section or gig group, and what they can sing, are recorded in divisions only; someone who can sing
B can sing B1 and B2.
_Avoid_: Part, sub-voice

**Voice capability**:
A User's ability to sing a Voice division: one they report themselves, or are placed to sing in a
Section, which they cannot take back while placed there. Being able to sing a whole Voice family means
being able to sing both of its divisions.
Joining a gig group or Rekryteringskommittén in a Voice requires a matching capability or a Section
Voice when joining; later changes to either do not end the participation.
_Avoid_: Section Membership, vocal range

**Part**:
A line in a specific arrangement (*stämma* in a score), labelled with a Voice.
_Avoid_: Voice family, Section

**Section**:
The people in one Choir who sing a given Voice, such as MKB1 (B1) or KKB (B); every Choir has
four non-overlapping Sections. A singer belongs to exactly one Section in each Choir they sing
in, and their Voice is a Voice division contained by that Section's Voice: B1 or B2 in KKB.
_Avoid_: Voice, part, stämma

**Membership**:
Being part of a Group, either through a Position appointment or independently as a singer or
Helper. Choir and Section Memberships are not bound to an Organisational year; membership in a
Section implies membership in its Choir.
_Avoid_: Enrolment, role

**Direct Membership**:
An explicit period of participation in a Group that depends on neither a Position appointment nor a
Choir placement, such as a Helper's participation.
_Avoid_: Position appointment, Choir placement

**Choir placement**:
One person's period in one Choir, with the Voices they sang in turn. The Voice decides the Section. Someone who
doesn't sing there, such as its Dirigent, has no Voice.
_Avoid_: Section Membership

**Helper**:
A person explicitly added to a Group without a Position in it; taking a Position ends their
participation as a Helper from the day it begins. The Board has no Helpers, while Choir and Section singers
retain their singing Membership when they take or leave a Position.
_Avoid_: Position holder, singer

**Representative**:
Someone who publishes Posts and organises Events in a Group's name: any member of the Board or a
committee, a Section's Stämförälder, or a gig group's Gigledare. Nobody represents a Choir.
_Avoid_: Owner, Admin, Position holder

**Organisational year**:
The period from 1 July through 30 June, labelled by its two calendar years: 26/27 means
1 July 2026 through 30 June 2027. Someone joining an annual Group partway through the year
still belongs to that year's Group.
_Avoid_: Calendar year, season

**Annual group**:
A Group for one Organisational year, such as Styret 26/27, that year's Sexmästeri, or that
year's Turnékommitté; the next year's Group is a different Group of the same type.
Arkivariet and Webmästeriet also renew annually, while the book committees,
Jubileumskommittéer, gig groups and Other Groups have no yearly renewal.
_Avoid_: Continuing group with yearly editions

**Book committee**:
Utantillkommittén, Gröna boken-kommittén or Svarta boken-kommittén, each appointed every few years to publish its book,
with none in between. It becomes known by the year the book came out, such as Utantillkommittén 2025, so it is renamed
then. The next one is another Group of the same type, and at most one of each type is active.
_Avoid_: Standing committee

**Jubileumskommitté**:
A Group appointed for one anniversary, of CSK or of a Choir, and named after it, such as Jubileumskommittén DK 40 år.
All share one Group type, and several can be active at once.

**Patet** (plural **pateter**):
Someone who has been in a committee that is over: an annual Group of an earlier year, such as Sexmästeriet 25/26, or
an archived book committee, Jubileumskommitté or Other Group, such as Utantillkommittén 2025. A Post or
Event can still be for that Group, and then reaches everyone who was ever in it, also those who left during the year.
_Avoid_: Former member, which is a membership status

**Föräldramötet**:
The continuing Group consisting of the current Stämföräldrar and the current Board's
Sekreterare. It has no yearly renewal of its own; its membership follows those appointments.
_Avoid_: Annual group

**Rekryteringskommittén**:
The annual Group of the Vice ordförande and Helpers each chosen as a Voice family, usually one
for each of S, A, T and B. Extra Helpers have a Voice family too; the Vice ordförande has none.
_Avoid_: Gig group, Section

**Valberedningen**:
The annual Group that prepares elections. It should include someone from each Choir; a singer in two
Choirs counts for both. A missing Choir is a reminder, never a rule.

**CSK-wide**:
For CSK as a whole rather than internal to one Choir; members from any Choir can participate.
A CSK-wide committee can have its own formal Positions, as each Turnékommitté has an
Ekonomiskt Ansvarig.
_Avoid_: Choir-scoped, all Choirs separately

**Choir-scoped**:
Specific to one Choir, with the same Position recurring in each Choir.
_Avoid_: CSK-wide

**Section-scoped**:
Specific to one Section, as its Stämförälder Position.
_Avoid_: Choir-scoped, CSK-wide

**Position**:
A formal organisational responsibility (Swedish: *post*), such as Ordförande, Dirigent,
Konsertmästare, Stämförälder, or a Turnékommitté's Ekonomiskt Ansvarig, with at most one
holder at a time in its particular context. A Position can be vacant and is distinct from a
permission role; use Post only for a news announcement.
_Avoid_: Post, role, title, Admin

**Position appointment**:
One person's tenure in a Position in a particular context; its defined Group Memberships may
include that context, other Groups, or both. A Choir- or Section-scoped appointment requires
existing Membership there; renewal beyond an appointment's end is explicit.
_Avoid_: Separate appointment per Group

**Position context**:
The Group in which a Position is held and that gives the responsibility its specific meaning,
such as the Choir whose Konsertmästare is appointed. Membership in additional Groups does not
change the context.

**Position holder**:
A person with a Position appointment; replacing them transfers the places in Groups that
come through that appointment to their successor.
_Avoid_: Officer, role owner

**Gig group**:
An ensemble of singers assembled for gigs, potentially from several Choirs. Every member has
a Voice division in that ensemble, independent of their Section placement.
_Avoid_: Gig event, committee

**Gigledare**:
A member of a gig group responsible for leading it, through a Position appointment.
Like a Stämförälder, taking or leaving the Position preserves their existing Membership.
_Avoid_: Gigmästare

## Messaging

**Conversation**:
A private exchange between Users, either a Direct Conversation or a Group Conversation.
_Avoid_: Chat, thread

**Direct Conversation**:
A Conversation formed by exactly two distinct active Users. There is at most one
Direct Conversation for a pair of Users; after Erasure, its retained history is
read-only for the remaining User.
_Avoid_: DM, private message

**Group Conversation**:
A named Conversation between multiple Users. A User joining or rejoining can view its
retained history from the beginning; after leaving, they retain read-only access to the
history visible when they left.
_Avoid_: Group chat

**Conversation Membership**:
A User's active or former participation in a Conversation. It is the source of
authority to view and send Messages in that Conversation.
_Avoid_: Participant, recipient

**Message**:
Text sent by an active Conversation User within a Conversation.
_Avoid_: Chat, DM

**Unread State**:
A User's position before the latest Message they have seen in a Conversation. It records that
the User opened the Conversation, not that they viewed each individual Message.
_Avoid_: Read receipt, seen state

**Read Receipt**:
An indication to the other participants that someone opened the Conversation through a Message,
whoever wrote it. Both people must share Read Receipts to see one.

**Erased Authorship**:
The identity-free authorship state of a retained Message after its author exercises
Erasure.
_Avoid_: Deleted message, anonymous User

## Events

**Event**:
A dated entry in the CSK calendar: anything the choirs could put in their calendar, from a
rehearsal or gig to a körmöte or a room Booking. Events are flat, with no nesting. An Event's
own page in the Hub is its Event page.
_Avoid_: Activity, appointment, Event detail (for the page)

**Event type**:
The fixed kind of an Event: Rehearsal, Gig, Concert, Social, Rephelg, Körmöte, Booking,
Meeting or Other. A Körmöte is its own type; Meeting covers other meetings, such as the Board's.
Rehearsal, Gig and Social carry fields of their own.
_Avoid_: Category, tag

**Event Draft**:
An Event that is not yet published, visible only to those who may edit it. Publishing makes it
visible to its Audience, or to everyone in CSK, and a published Event never becomes a Draft again; it is cancelled
instead, and stays visible, struck through. Distinct from a Post's Draft.
_Avoid_: Unpublished event, hidden event

**Organiser group**:
The Group responsible for an Event, such as the Gigmästeri for a gig or the Sexmästeri for a
sittning. Without one, the member who created the Event organises it. The organiser decides who may edit the Event, never who it is for.
_Avoid_: Host, owner, Audience

**Target**:
One rule for who a Post or Event is for. A Target names one thing: a Group, a Voice capability such as
"Can sing B2", or every past committee of one type. Targets together are all of one kind. Matching one is enough.
_Avoid_: Invitee, recipient, filter

**Audience**:
The Users an Event is for, worked out from its Targets and chosen membership statuses, the Memberships and
status on the Event's date, and current Voice capabilities. The Audience is never stored. Without Targets it
can be everyone in CSK with one of the chosen statuses, whatever their Memberships. Others may be able to see an Event without being in its Audience.
_Avoid_: Invitees, guest list, attendees

**Participation mode**:
What an Event collects from its Audience in advance: nothing, a Response (Yes, No or Maybe,
or strictly Yes or No with attendance expected), or a Registration from whoever wants to come.
Each Event type has a default the organiser may override.
_Avoid_: RSVP type, invitation type

**Response**:
A User's answer in advance to an Event in one of the two response modes: Yes, No or Maybe, or
strictly Yes or No, where a No needs an Absence reason. Anyone the Event is visible to as a member may answer, but
only the Audience is asked to, and only until the Event starts; an answer after the respond-by deadline counts but is late. Who
answered what is visible to those who can see the Event, except on a Rehearsal, where only those who manage it
see it; a message or reason only to the User and the organisers.
No Response means "not answered yet", never a No. Shown as "RSVP" in the Hub.
_Avoid_: RSVP (outside the Hub's copy), reply, Registration, Attendance

**Registration**:
A User's sign-up for an Event in Registration mode, with their answers to the organiser's
questions. Anyone the Event is visible to as a member signs up, for themselves, once, until the sign-up deadline (or
the start without one); they may edit their answers until then and withdraw until the start.
A Registration either holds a confirmed place or waits on the Waitlist. Withdrawing keeps the
row and its answers; the answers are visible only to the User and the Event's managers.
_Avoid_: RSVP, Response, ticket, booking

**Waitlist**:
The Registrations waiting for a place at an Event whose capacity is taken, first come first
served by when they signed up. Before the deadline the first in line gets a freed place by
itself; after it, an Event manager promotes them. A promoted User is notified.
_Avoid_: Queue (in the Hub's copy), reserve list, standby

**Absence reason**:
Why a User answers No: one of the Admins' preset reasons, such as Sick or Exam, or their own
words. A reason is required in the strict response mode and optional otherwise. Preset reasons
are archived, never deleted, and an archived one stays on the Responses that give it.
_Avoid_: Excuse, apology

**Event detail**:
A labelled value an organiser shows on an Event, such as "Dress code: Kavaj" or "Bring: Music
folder". Information to the Audience, in the organiser's order; never something the Hub
interprets, such as a time or a place.
_Avoid_: Field, property, Event page

**Location**:
A reusable venue an Event is held at, such as Repsalen, with an address and a map link. An
Event may name a Location, describe its place in free text, or both. Locations are archived,
never deleted.
_Avoid_: Venue, room, address

## Sign-in and API access

**Login Client**:
An OAuth client that signs Users in through CSK Hub and so receives Login Claims. A client
that only obtains machine access is not a Login Client.
_Avoid_: Application, integration, relying party

**Claim group**:
An Admin-enabled setting on a Login Client that releases one list-valued Login Claim
computed by the Hub for the signed-in User. The Hub decides who qualifies.
_Avoid_: Permission group, role, scope

**Login Claim**:
Information the Hub releases about the signed-in User to a Login Client in UserInfo, such as
the roles a claim group grants. It is not an access token scope.
_Avoid_: Scope, attribute, profile field

**API Scope**:
A permission an access token carries for Hub APIs. It is either Delegated Access or Machine
Access, and each kind is issued only through its own grant.
_Avoid_: Choir-scoped, Section-scoped, Login Claim

**Delegated Access**:
An API Scope with the `user:` prefix, which acts on behalf of the signed-in User. It is issued
through token exchange after explicit consent at sign-in and is limited by the User's current permissions.
_Avoid_: Impersonation, user scope

**Machine Access**:
An API Scope with the `api:` prefix, which acts with no User involved. It is issued only through
the client credentials grant, is configured only by an Admin, and bypasses user-level
restrictions.
_Avoid_: Service account, system access, bot access
