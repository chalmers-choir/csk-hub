# Application authorization

Hub-owned HTTP operations authorize through `core/authz`. Better Auth owns authentication,
sessions, and permissions on its native endpoints. The [authz module guide](../apps/api/src/core/authz/README.md)
covers the calling contract and registering actions. The [authorization ADR](adr/0007-application-authorization-uses-domain-policies.md)
records why the Hub uses domain policies.

## Request boundary

Protected routes declare the `requireMember` middleware, which resolves the request once and
gives the handler `c.var.authorization` and `c.var.actor`. Session validation bypasses Better
Auth's cookie cache and refresh, and actor resolution reloads the User's active status and
role. The API forwards Better Auth's cookie deletions for expired or revoked sessions. Use the
actor from `c.var.actor` or `requirePermission`, and load resource and relationship facts from
trusted server reads.

Use `can` for UI hints and `requirePermission` at the protected operation. The web router
uses the cached session to shape navigation. The API rechecks access independently for
every protected read and command. Admin access is granted by individual policies. See the
[web shell guide](../apps/web/src/app/README.md#session-and-access) and the
[HTTP API guide](http-api.md#wire-conventions) for navigation and denial behavior.

## Transaction boundaries

Use one actor snapshot for the checks within an operation. A fresh snapshot rejects
revocations, deactivations, and role changes visible at the check. Coordinating a later
change with a write requires the feature and the permission-changing operation to share
a locking protocol. A preliminary check before a native Better Auth command or external
delivery cannot make that later effect atomic with session revocation.

- **Posts.** Validate the session before leasing a transaction connection and reload the
  actor inside the transaction. Reads use a read-only, repeatable-read snapshot so the
  reader, relationships, and Posts come from the same committed state. Writes lock
  relationship facts before the Post to coordinate with Membership changes and Group
  archival. A read marker rechecks current visibility before recording it. See
  [Post access](../apps/api/src/core/authz/POLICIES.md) and the
  [Post authorization tests](../apps/api/test/authz-adoption.test.ts).
- **Events.** Take the User advisory lock before the Group archive and Event locks to
  coordinate with departure, handover, and archival. Recheck the organiser after acquiring
  the Event lock and refuse the operation if it changed. Instance reads hold an Event shared lock while
  loading the protected data. See [Event access](../apps/api/src/features/events/access.ts) and
  [delegation tests](../apps/api/src/features/events/read-models/event-delegation.test.ts).
- **Organisation and profile.** Organisation middleware checks `org.manage` before parsing
  input. Profile writes take a User `FOR NO KEY UPDATE` lock before the transactional
  guard to avoid concurrent shared-lock upgrades. See the
  [organisation guide](../apps/api/src/features/org-structure/README.md#integration).
- **Messaging.** `app.access` establishes fresh active identity. Conversation Membership
  and departure cutoffs govern access to Messages. Send authorization precedes retry
  lookup and append. See the [Messaging guide](../apps/api/src/features/messaging/README.md).

## Group representation

Group policies use a current Position appointment in the exact context Group. Dates use
Stockholm calendar days with inclusive starts and exclusive ends. The organisation
catalogue supplies either a context Membership grant or a direct Membership prerequisite
covering the appointment. A derived Membership in a different Group counts toward
audiences without supplying representation authority in that Group. Use the complete
facts from `getGroupAuthorizationFacts` or its locking counterpart, since roster summaries
omit attributes the policies need. See the [Groups schema guide](schemas/Groups%20-%20DB%20Scheme.md)
for examples.

## Events

Admins and current Position holders in the exact active non-Choir Organiser group can
manage its Events. Only Admins ordinarily manage Events with a Choir, archived Group,
or no organiser. Updates check both the current Event and the proposed organiser.
Creator identity and audience Targets leave management authority unchanged. Delegated
pickers expose names and IDs. Admins also see emails and manage the shared Location and
Absence reason catalogues.

### Scheduling Choirs' Series Rehearsals

`event.scheduleRehearsals` grants Admins and current Position holders in an active Board
Group access to the Rehearsal schedule. A current Dirigent can use it for their own
active Choir. They can preview and generate a Series, publish its Drafts, and manage an
existing Series Rehearsal when their Choir is both the Organiser and the only Target,
with no Voice family restriction. An update under the Dirigent grant must preserve that
scope. The Board's grant covers Rehearsals in a Series whose only Target is one whole
Choir. Updates under that grant keep the organiser and the Event's type, Series and
whole-Choir Target shape. The tool is at `/events/manage/rehearsals`.

### Event participation access

The [Events schema guide](schemas/Events%20-%20DB%20Scheme.md#audience-and-responses)
describes audience timing and eligibility to respond. Calendar reads share that check
with `event.view`. The Event page shows the viewer their own Response comment and
reason. Admins can see the full Responses in the Event editor. See
[Events HTTP tests](../apps/api/src/features/events/http/routes.test.ts) for examples of
audience access, delegation, privacy, and the Board grant.

### Deferred participation workflows

The following rules apply when implementing delegated access to private Responses,
Registrations, and Attendance. The [original Response issue](https://github.com/herr-ek/csk-hub/issues/120)
records their exclusion from the initial Response workflow.

- Private Response comments and reasons and all Registration comments and answers,
  including withdrawn Registrations, are for the submitting User, Admins, and current
  Event managers. An erased record has no self grant. Admins and current Event managers
  may see the retained non-identifying record.
- Attendance is visible to the subject, Admins, and current Event managers. A current
  Stämförälder in an active Section may also view, record, or correct Attendance for Rehearsals
  and Concerts when the subject belonged to that exact Section at Event start. This
  grant covers Attendance only.
- Recording or correcting Attendance requires a Published Event and a subject in its
  Audience. Existing records remain readable after cancellation.
