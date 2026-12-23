# Events

The CSK calendar covers Events, who they are for, and where they are held. Terminology lives in
[`GLOSSARY.md`](../../../../../GLOSSARY.md#events). The [Events schema guide](../../../../../docs/schemas/Events%20-%20DB%20Scheme.md)
explains storage and points to the database constraints.
This module covers what an organiser writes: the Event, its extension row, Targets, Event
details and Locations, what each User reads: their upcoming Events and each Event page, and the
Audience's Responses with the Absence reasons they give. Registrations and Attendance come later.

## The write path

Application code writes the tables in `src/core/db/schema/events.ts` only through this module.
This is a convention, not a test. `bun run ops seed-events` is the deliberate exception: it writes
the tables directly, so that scripts never depend on a feature, and keeps these rules by hand.

The following rules are enforced by the Events module:

- An extension row exists exactly when the type has one: a Rehearsal has a `rehearsal` row, a
  Gig a `gig` row and a Social a `social_event` row; the other types have none. Changing the type
  replaces the row and drops the old type's fields.
- A new Event is a Draft. Draft → Published → Cancelled, and a Cancelled Event can be reinstated
  (Published). A Published Event never returns to Draft.
- Without a Participation mode, an Event takes its type's default (`DEFAULT_PARTICIPATION_MODE`).
- An all-day Event runs from 00:00 on its first day to 00:00 on the day after its last, in
  Europe/Stockholm. The command takes the two calendar dates, never timestamps.
- A Location, Organiser group or Target group must be active when it is chosen. One the Event
  already has stays when it is archived later, so editing an old Event never forces a change.
- The description is parsed through the Events document schema (`event-document.ts`: emphasis,
  lists and links), never the Posts one, and a document with nothing to read is stored as null.
  Words the schema cannot hold are refused (`description-invalid`), not dropped; see
  [`rich-text`](../../../../web/src/features/rich-text/README.md) and
  [ADR-0005](../../../../../docs/adr/0005-post-content-is-stored-as-the-editor-document.md).
- Event details keep the order they are given in, and each has a label and a value.
- A Location's map link is a web address, since it is shown as a link. Locations are archived,
  never deleted.
- Only the Event's Audience responds, through `inAudience`, and only before the Event starts;
  after that, what happened is Attendance. A Response is replaced, never removed, and every
  change sets `respondedAt`. One after `respondBy` is accepted and late.
- In `ResponseRequired` a reason with No is optional; only an active Absence reason can be
  picked, except the archived one the User's Response already gives. Absence reasons are archived,
  never deleted.

The database enforces the rest, and the module reports it as a violation like its own rules: the
CHECKs on times and the respond-by deadline, the `event_participation_mode_change_check`
trigger, which refuses a mode that would strand Responses or Registrations, the
`event_response_check` trigger, which takes Responses only to a Published Event in a response
mode and in the strict mode only Yes, or No with a reason, the one-reason-only-with-No CHECKs,
and the unique Target, active Location name and active Absence reason label. The module checks
its own rules first, so a violation names the rule (`maybe-not-allowed` rather than the
trigger's `absence-reason-required`); the mapping catches only races. Deleting an Event never fails for what is recorded on it; the
caller warns first.

## Interface

`@/features/events` is the API's own. The universal parts live in `@csk-hub/shared/features/events`:
`model` holds the Event types, `DEFAULT_PARTICIPATION_MODE`, `statusChangesFrom`, the Stockholm
time helpers, the result types and `EVENT_VIOLATIONS`; `form-values` holds the Event form's values.
The web app's own `eventBody` turns its form's values into the create and update request body.
`@/features/events/http` serves everything below under `/api/v1/events`.

Every command takes the database client or a transaction as its first argument, so a caller
can make it one step of a larger transaction; a refused command rolls back only its own
savepoint. Commands return `{ success: true, data }` or `{ success: false, error }`, where
`error` is an `EventViolation`. Rule violations, including constraint and trigger violations,
never surface as thrown errors.

- Events: `createEvent` (takes the acting User as `createdBy`), `updateEvent`, which saves the
  whole form as one change, `changeEventStatus`, `deleteEvent`, and `getEventDeletionImpact`,
  which counts the Responses, Registrations and Attendance a delete removes.
- Rehearsal series: `createRehearsalSeries`, one Series of Draft Rehearsals for a whole Choir on
  the given dates, all or nothing and at most `MAX_SERIES_DATES`; `setEventLocation` changes only
  an Event's Location. `weeklyDates` in the model lists a weekday's dates for the preview.
- Locations: `createLocation`, `updateLocation`, `archiveLocation`.
- Responses: `respondToEvent`, which takes the responding User and returns whether the answer was
  late. Absence reasons: `createAbsenceReason`, `renameAbsenceReason`, `archiveAbsenceReason`.

**Commands check no permissions.** Callers must establish authority before invoking them. The
Audience check of `respondToEvent` is a rule of the Event, not a permission: the caller still
establishes active identity.
Protected management reads and commands take `EventsAccess` from
`access.ts`: the database and an authorizer that resolves the request's actor afresh on a
connection, which the HTTP layer binds to the request's validated session.
When managing an Event, authorize the instance with its `event.*` policy. See
[Event authorization](../../../../../docs/authorization.md#events) for organiser
scope, the Board and Dirigent rehearsal grants, and delegated field access.

## The Audience

Calendar and Response reads share `inAudience` and use effective Memberships from
org-structure. See the [schema guide](../../../../../docs/schemas/Events%20-%20DB%20Scheme.md#audience-and-responses)
for Target matching and timing. To find Users who have yet to respond,
`listActiveAudience` in `responses.ts` applies `inAudience` to every User
with a Membership in a Target's groups that day (org-structure's `listMembershipsOnDate`), or to
every User for an Event without Targets, and leaves Deactivated Users out. Each comes with their
Association membership status: Passive and Former members may respond, but the Event page's count
of who has not answered leaves them out, and the Admin's list marks them so the page can hide them.

A Rehearsal is labelled by its kind (`rehearsalKind` in the model), derived from its Targets and
Series: Choir rehearsal, Extra rehearsal, Sectional rehearsal or Rehearsal.

## Calendar

`GET /events` lists the signed-in User's upcoming Events, and `GET /events/{eventId}` is an Event
page; the web app shows them at `/events` and `/events/$eventId`. Their reads are in
`calendar/query.ts`:

- Only Published and Cancelled Events are shown, and only to their Audience; a Cancelled Event
  stays, struck through. An Event is upcoming until it has ended, so ongoing ones still show.
- An Event page the viewer may not see answers exactly like a missing one: a Draft for everyone,
  Admins included (they have the admin page), and any other Event outside the viewer's Audience
  unless they are an Admin or current Event manager.
- A Gig's external contact is personal data for organisers only. The calendar reads never select
  it.
- `/events?type=Gig` narrows the list to one type, after the Audience is computed. The filter only
  offers types the User has coming up, and only appears when there is more than one.
- A Published Event in a response mode shows the User's own answer in the list, or that they have
  not answered and by when, highlighted once the deadline has passed. At the top of its page the
  Audience answers (`POST /events/{eventId}/response`): Yes is saved in one tap, No opens a
  dialog for the reason. A card at the bottom shows who answered what and how many have not, by
  name only: the page reads no one's comment or reason but the viewer's own. On a Rehearsal only
  the viewers who may manage it (`event.read`) get that card; the read leaves the names out for
  everyone else.

For delegated Response access, Registrations, or Attendance, see the
[deferred participation rules](../../../../../docs/authorization.md#deferred-participation-workflows).

## Management

The web app's `/events/manage` lists the Events the viewer may manage (`GET /events/managed`),
`/events/manage/new` creates one (`GET /events/form-options`, `POST /events`), and
`/events/manage/$eventId` edits it and moves it through its lifecycle (`GET /events/{eventId}/editor`,
`PUT /events/{eventId}`, `POST /events/{eventId}/status`, `DELETE /events/{eventId}`). For Admins
the editor read also carries every Response with its reason, comment and late flag, and who has
not answered. The `/admin/events` pages show the same screens to Admins; `/admin/events/locations`
keeps the shared Locations and `/admin/events/absence-reasons` the Absence reasons.
`/events/manage/rehearsals` is the Rehearsal schedule (`GET /events/rehearsal-schedule`, the
preview, `POST /events/rehearsal-series`, the publish and `PUT /events/{eventId}/location`).

```text
read-models/   one read per screen, shaped for it: list/, editor/, locations/, absence-reasons/,
               responses/, schedule/
rehearsal-schedule.ts   the schedule's preview, Series creation and publishing in its scope
http/          the routes, and `event-input.ts`, which turns the form's body into `EventInput`
```

Every command route establishes active identity (or `event.administer` for Locations and Absence
reasons), validates the body, checks the exact Event policy with trusted facts and locks in the
command's transaction (`withEventPermission`, `withRehearsalSchedulePermission`), runs one module
command, and answers a violation as 409 with its code (`title-required` as `TITLE_REQUIRED`); a
denial is 403. Reads and form options name Groups by their label parts, which the web app
translates and sorts. The web app maps the code back to the kind, translates it from
`Events.errors` and shows it beside the field `ERROR_FIELD` names, so adding an `EventViolation`
means adding it to `EVENT_VIOLATIONS`, its message to every catalogue and its field to
`ERROR_FIELD`; the typecheck fails until you do.

## Tests

The tests run against a real, freshly migrated database created beside the local one in
`POSTGRES_URL` and dropped afterwards (`test/database.ts`). Without a reachable local Postgres
they are skipped with a warning. `test-support.ts` writes the groups the tests name directly,
since this feature reaches org-structure only through its entrypoint. `schema.test.ts` tests the
database's own constraints by writing the tables directly. `http/routes.test.ts` tests the
routes through HTTP: audience visibility, organiser and Admin scope, Responses, the lifecycle, the
Rehearsal schedule, Locations and Absence reasons.
