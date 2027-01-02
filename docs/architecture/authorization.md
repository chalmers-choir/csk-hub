# Authorization

How Hub decides who may do what. This is the starting point for the topic:

| I want to | Read |
| --- | --- |
| Understand how a request is checked | This page |
| Check a permission in code, or add one | [Authorization how-to](../development/authorization.md) |
| Know who may write, read and manage Posts | [Post access](../domain/posts.md) |
| Know who may see and manage Events | [Event access](../domain/events.md#who-may-do-what) |
| Know who may read a Conversation | [Messaging](../domain/messaging.md) |
| Know what other applications may learn or do | [OIDC integrations](../../apps/api/src/core/auth/oauth/README.md) |
| Look up the exact rule | The `*-policies.ts` files in [`core/authz`](../../apps/api/src/core/authz), and the test beside each for examples |
| Know why it works this way | [ADR 0007](../adr/0007-application-authorization-uses-domain-policies.md) |

## The model

- **Better Auth** owns signing in, sessions, and permissions on its own endpoints.
- **Hub** decides everything else in `core/authz`. Each action, such as `post.publish`, has one
  policy: a plain function of the person acting and facts about the resource.
- **Features** load those facts from the database and call the policy. The module never imports a
  feature and never loads a resource.
- **The API decides.** The web app uses the same answers only to shape navigation and hide buttons.

Being an Admin grants nothing by itself: each policy says what an Admin may do. An Admin can't read
someone's private Draft, for example, or publish as a Choir.

### Own session management

Settings reads active device metadata from `GET /api/v1/account/sessions`. The caller must have an
active, authoritative Hub session; impersonated sessions cannot list or revoke other devices. The
response includes session IDs, expiry, device and IP metadata only, never the authentication token.
Unlike Better Auth's native session-list route (which requires a session less than 24 hours old), it
works for the full valid session lifetime.

To end another device, `DELETE /api/v1/account/sessions/{sessionId}` first restricts the ID to the
caller's own active non-impersonated sessions, then delegates revocation to Better Auth's
authoritative sensitive-session check. The native library's freshness policy is unchanged.
The current device uses the existing sign-out flow, which cleans up its push subscription first.

### Acting for a Group

Someone who **represents** a Group publishes Posts and organises Events in its name, apart from
[official Events](../domain/events.md#official-events), which only some Groups create. Who represents a Group depends on
the type of Group:

| Group | Represented by |
| --- | --- |
| The Board, a committee or another Group | Every current member |
| Föräldramötet | Every current member for Events. Nobody for Posts. |
| A Section | Its Stämförälder |
| A gig group | Its Gigledare |
| A Choir | Nobody. Its [rehearsals](../domain/events.md#scheduling-choir-rehearsals) and [concerts](../domain/events.md#concerts) have rules of their own |

- **Any Membership counts**, also one that a Position in another Group brings with it: the Board's
  Sexmästare represents Sexmästeriet, and so does each Helper in it.
- **Only a current Group is represented**: one that isn't archived and, if it is annual, only during its
  Organisational year. Admins represent every current Group.
- **This year's Group takes over from last year's.** On 1 July the new Sexmästeri starts managing the
  Posts and Events of earlier ones, and their members stop. What was published stays in the old
  Group's name, but nothing new can be.
- An archived Group has no successor. Only Admins manage what it leaves behind.

The table is `REPRESENTATIVES` in
[`group-policies.ts`](../../apps/api/src/core/authz/group-policies.ts); the typecheck asks for a line when
a Group type is added.

Memberships and appointments count from their start date until the day before their end date, in
Stockholm time. See [Organisation](../domain/organisation.md) for Positions and the Memberships they
bring.

## How a request is checked

Protected routes declare the `requireMember` middleware. It validates the session against the
database, bypassing Better Auth's cookie cache, and reloads the User's status and role. The handler
gets `c.var.authorization` and `c.var.actor`. A revoked session, a deactivation or a changed role
therefore applies from the next request.

Take the acting User only from there, never from submitted data. How a refusal is answered (401, 403
or 404) is in the [HTTP API guide](../development/http-api.md#wire-conventions).

## Transaction boundaries

One operation uses one snapshot of the actor for all its checks.

**Lock to protect data that must add up, never just to make a permission change take effect instantly.**
If someone's Membership, Position or role changes during a request, that request may still finish with what
it checked. The change applies from the next one. Lock what two people could otherwise break together, such
as the last place at an Event, the order of Messages, or two edits of the same Post.

Read from a read-only, repeatable-read snapshot when several queries must agree, and take no locks.

- **Posts.** Validate the session before leasing a transaction connection and reload the
  actor inside the transaction. Reads use a read-only, repeatable-read snapshot so the
  reader, relationships, and Posts come from the same committed state. Writes lock
  relationship facts before the Post to coordinate with Membership changes and Group
  archival. A read marker checks visibility once and takes no locks. See the
  [Post authorization tests](../../apps/api/test/authz-adoption.test.ts).
- **Events.** Reads use one snapshot. An edit locks the Event before checking who organises
  it, and a sign-up locks it so that places add up. Group facts aren't locked. See [Event access](../../apps/api/src/features/events/access.ts)
  and the [delegation tests](../../apps/api/src/features/events/read-models/event-delegation.test.ts).
- **Discussions.** The Post or Event decides who may comment and react, so each write holds
  a shared lock on it, without locking the User or Groups, and checks `discussion.access` in the same
  transaction. A recall or deletion waits for the write, or the write finds nothing to comment on.
  `comment.delete` grants moderation only to Admins or organizational managers of Group-published Posts
  and Group-organised Events, in addition to the Comment's author. `comment.edit` grants only the author
  while the discussion is still accessible.
- **Organisation and profile.** Organisation middleware checks `org.manage` before parsing input by default. Only explicit gig-group and shared command routes admit a current gig coordinator; shared commands recheck the exact target and grant inside the transaction. Profile writes take a User `FOR NO KEY UPDATE` lock before the transactional
  guard to avoid concurrent shared-lock upgrades.
- **Messaging.** `app.access` establishes fresh active identity. Conversation Membership
  and departure cutoffs govern access to Messages. Send authorization precedes retry
  lookup and append. See [sending a Message](../domain/messaging.md#sending-a-message).
