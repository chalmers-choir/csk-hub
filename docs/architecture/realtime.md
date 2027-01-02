# Real-time delivery

How a change made by one person reaches everyone's open pages, and becomes a push notification when
nobody is looking. To turn it on, see [configuration](../operations/configuration.md#live-updates).

## Using it from a feature

1. In the write's transaction, queue the change with `queueActivity` for named Users, or
   `queuePublicActivity` for a change everyone may see
   ([`outbox.ts`](../../apps/api/src/core/realtime/outbox.ts)). A notification body makes it eligible
   for push.
2. After the commit, call `c.var.services.scheduleDelivery()`.
3. In the web app, add the reads it changes to `affectedReads`
   ([`realtime-reads.ts`](../../apps/web/src/app/realtime-reads.ts)).

## Design

CSK Hub uses standard SSE and Redis Streams. Better Auth authenticates the API-owned
endpoint; browsers never connect to Redis or receive broker credentials. Postgres
stores Messages, read cursors and a transactional per-User delivery outbox. Recipient
activity streams in Redis carry only outbox IDs, with approximately 1,000 entries and 24-hour expiry.
Redis is not the source of truth: pending deliveries and scheduled deadlines live in
Postgres. A supervised worker in each API process delivers the outbox independently of
incoming requests.

## Ownership

`core/realtime` owns the shared delivery system: transactional enqueue, Redis transport,
authenticated SSE, acknowledgement handling, push fallback, retries, retention and the delivery
worker. It imports no features. The event contracts (`events.ts`, `toast-text.ts`) live in
`packages/shared/src/core/realtime`, so the web app reads the same schemas. The web app's
connection lives in `apps/web/src/core/realtime`.

`createRealtimeRouter({ policy, connectBroker, shutdown })` (`http.ts`) binds the HTTP endpoints
to required feature checks for current delivery access and authoritative read state. Only the
host (`createHost` in `src/api/host.ts`) connects to Redis: it builds `connectBroker` from
`REDIS_URL` and hands it to the router and to outbox delivery. Without `REDIS_URL` it starts no
delivery and the stream answers 204. `mountRoutes` (`src/api/routes.ts`)
mounts it at `/api/realtime` with `conversationActivityPolicy` from the public
`features/messaging/activity` entrypoint, and `createApi` (`src/api/app.ts`) puts it behind the
Hub Origin rule: unsafe requests must carry
Hub's Origin, and a stream request that sends an Origin must send Hub's.
`GET /api/realtime/events` is the event stream (frames documented as `ActivityStreamFrame` in
the OpenAPI contract, typed by `activityStreamFrameSchema`) and `POST /api/realtime/ack` the
acknowledgement. Both read the session afresh through the API's request resolution, then recheck
the stored session; impersonated sessions get neither. Their failures carry no body: the stream answers 204 (no real-time delivery or no own session), the
acknowledgement 401, 403 or 404.

Messaging owns Conversation membership, read-cursor rules and its delivery policy. Features
schedule delivery only through the API's `scheduleDelivery` dependency (`c.var.services.scheduleDelivery()`
in a route, or passed into a service such as notification broadcast's `notifyUsers`), called after
the write commits. Notification broadcast owns recipient search, delivery-mode selection and
queued-versus-sent results. The policy is passed explicitly, with no global registration or
permissive default for protected deliveries.

## The delivery worker

Why the worker runs inside each API process:
[ADR 0015](../adr/0015-real-time-delivery-runs-in-a-worker-inside-each-api-process.md).

A feature saves its data and delivery records in one Postgres transaction. After commit, it calls
`scheduleDelivery()`, which wakes the process's worker (`startActivityWorker` in `worker.ts`).
Writes do not wait for delivery. Draft-only Post changes, unchanged read cursors and exact
Message retries do not wake it.

The worker starts with the API process and drains pending work at once, so work left by a
crashed or stopped runner resumes on startup without any request. It then waits for the next
publication, push, retry or lease-expiry deadline (measured on the database clock), a wake from a
local commit, or its idle poll (five seconds), which finds work committed by other processes.

Each wave atomically claims up to five rows with `UPDATE ... RETURNING` and a
`FOR UPDATE SKIP LOCKED` subquery, then processes them concurrently. Conversation changes
take priority over public fan-out. Each dispatch processes up to 50 rows and stops claiming new
work after 20 seconds. Ninety-second leases coordinate runners. An abandoned lease
becomes claimable when it expires. Transient database failures retry with backoff (one to eight
seconds). Publication and push failures keep their own retry deadlines, doubling from two
seconds to at most a minute per attempt. Publication retries until the record is delivered or
expires; Web Push gives up after twelve claims of the record (`MAX_DELIVERY_ATTEMPTS`, about
seven minutes) and logs `realtime.push.abandoned`. Redis publication failures do not prevent due
Web Push.

On `SIGTERM` the API ends open event streams (browsers reconnect, to another runner if there is
one), stops claiming, finishes the current wave, releases its leases, finishes in-flight requests
and exits. Work that remains stays in Postgres for the next runner.

### Monitoring

Watch these log events when live updates or notifications go missing. Logs never include message text
or credentials.

| Log event | Meaning |
| --- | --- |
| `realtime.worker.pending` | Every minute: the pending count and the age of the oldest record. |
| `realtime.worker.backlog` | The same as a warning, once the oldest has waited over two minutes. |
| `realtime.publish.retry`, `realtime.push.retry`, `realtime.delivery.retry` | One delivery failed and will be retried. |
| `realtime.push.abandoned` | Web Push gave up on a record. |
| `realtime.dispatch.batch`, `realtime.dispatch.retry` | A batch was processed; the database failed and the batch will be retried. |
| `realtime.delivery.expired` | Unfinished records were removed. Retention removes records older than seven days, at most hourly. |
| `realtime.stream.unavailable`, `realtime.stream.interrupted` | A browser could not open its live updates, or lost them because of an error. |
| `realtime.redis.connection-error` | The connection to Redis failed. |
| `realtime.worker.started`, `realtime.worker.stopped` | The worker's lifecycle. |

## Read receipts

Each read moves one member's position, which every sharing participant may be looking at. In a Group
Conversation the refresh waits two seconds, and a recipient who already has one waiting gets no second
(`queueCoalescedActivity`). When many members open a Message at once, each recipient then gets one
refresh every two seconds at most, not one per reader.

## Event changes

`events.changed` names the Event when only one changed, so the app reads the lists and that Event again, not
every open Event. A sign-up, withdrawal or promotion sends `events.registrations.changed` instead: the lists don't show
Registrations, so only the Event itself is read again. Like read receipts it waits two seconds and is
sent once per recipient, so a rush of sign-ups doesn't make everyone read the Event once per sign-up.

## Typing indicators

Typing goes through a separate, short-lived Redis stream for each recipient. It carries the
Conversation, sender and expiry only. The frame adds the time left, which the browser counts down,
so that a device with the wrong clock still shows and hides the indicator on time. The host shares a lazy connection for short commands.
Each SSE connection reads both streams together, starting at the typing stream's tail even
on reconnect. Typing frames carry no event ID, so they cannot advance the activity cursor.

Only current participants can signal typing, and delivery checks both participants again.
The composer and server throttle signals to one per three seconds. The indicator disappears
after six seconds or when that person sends a Message. Without Redis it stays hidden.
Typing never enters the outbox and cannot trigger push or a toast.

## The event stream

Redis needs `EVAL`, `XADD`, `XREAD`, `XREVRANGE`, `EXPIRE`, `SET` and `MGET`; see
[configuration](../operations/configuration.md#live-updates) for setting it up. Each open browser
stream owns a blocking Redis connection. Browser delivery uses independent cursors, not a consumer
group that would divide events between a User's tabs.

The proxy must stream `/api/realtime/*` without buffering or compression, with an idle timeout above
the 15-second heartbeat (`deploy/Caddyfile`). Bun's own idle timeout is set to 60 seconds for the
same reason. More API processes can share the work, through the outbox's leases.

The stream rotates its connection after four minutes. Heartbeats occur at most every 15 seconds
and native EventSource reconnects with `Last-Event-ID`. The `ready` event carries a `reset` flag:
initial connections and invalid, future or trimmed cursors request an authoritative refresh. A
retained cursor resumes through replay, which is how a client catches up after being hidden,
offline or disconnected; nothing refetches on focus.
Redis failures do not roll back a committed Message: publication retries with backoff,
and due offline push can still proceed independently. Slow readers are
disconnected when the stream buffer exceeds its bounded capacity.

### Why the stream doesn't use Hono's `streamSSE`

`stream.ts` builds its own `ReadableStream` and `Response` rather than using `streamSSE` from
`hono/streaming`, on purpose
([issue 215](https://github.com/chalmers-choir/csk-hub/issues/215)). `streamSSE` would change three things:

- **Slow readers.** Each `streamSSE` write waits until the client reads it, and its buffer can't be
  sized in bytes. A client that stops reading would stall the loop, including its session checks,
  heartbeats and four-minute rotation, and hold its Redis connection until the socket times out.
  The stream instead queues up to 64 KB and disconnects the reader once about 64 KB more is
  waiting, so EventSource reconnects and replays from its cursor.
- **Headers.** `streamSSE` sets `Cache-Control: no-cache`, `Connection: keep-alive` and
  `Transfer-Encoding: chunked`. The stream needs `Cache-Control: private, no-store, no-transform`
  and `X-Accel-Buffering: no`, and `Connection` is forbidden over HTTP/2.
- **Errors.** `streamSSE` reports an error as an `event: error` frame, which isn't a documented
  `ActivityStreamFrame`. A Redis or database failure here closes the stream, and EventSource
  reconnects.

`stream-recovery.test.ts` checks the headers, the `unavailable` answer and the slow-reader
disconnect. Revisit this if `streamSSE` gains a byte-sized buffer or a non-blocking write.

If Redis is unavailable when establishing a stream, the endpoint returns a short valid
SSE response with a five-second retry interval and closes it. This keeps native browser
reconnection active; returning an HTTP error could permanently stop EventSource instead.
There is currently no disconnected-status banner or fallback browser polling. Open
screens can remain stale during an outage; ordinary database reads and writes continue.

Each stream checks the underlying session and account, bypassing the Better Auth cookie
cache, at connection, heartbeat and before exposing a received batch; when the check fails it
sends `unauthorized` and ends, and the web app reloads its session. Message-related events also
recheck current Conversation access. Impersonation cannot subscribe or acknowledge on another
User's behalf. Redis payloads contain no Message text, and
neither does the outbox: the policy's `withContent` reads it from the encrypted Message once access is checked and its current notification preference permits it.

## Toast payload

Features provide an optional `toast: { title, description? }` on the queued ActivityChange.
The browser renders the same bounded layout for every kind. A title is literal text or a
`{ key, values? }` descriptor for the `Realtime` translation namespace; parameters may themselves
be descriptors, such as the translated missing-sender fallback. Translation happens in the
viewing browser's locale, while names and message content remain literal text. Messaging captures
its Group Conversation name and sender when queueing, and adds the normalized snippet on delivery. Broadcasts use the same payload.

Outbox `title`/`body` and push scheduling retain their existing contract; toast previews do not
replace push content. SSE forwards the toast supplied by the producer. Events without a toast
can still refresh the view. Disabling Message or Post notifications strips notification payloads without
suppressing their authorized refreshes, as described in [notification choices](notifications.md#account-wide-notification-choices).

## Online presence

How Hub decides who is [Online](../domain/glossary.md). A visible tab reports recent input to `POST /api/realtime/presence` every 45 seconds until
five minutes of inactivity. Redis holds a 90-second flag per session. Tabs share it and
each device renews its own. Sign-out or revocation removes the session from lookups immediately.
An open stream alone never makes someone online.

Profiles and Conversations poll `POST /api/realtime/presence/lookup` once a minute in batches
of up to 100 IDs. Only enabled accounts with a valid, non-impersonated session can report or
read presence. As in the directory, Former members with access qualify and deactivated accounts
stay hidden. Members can't hide that they are online. When Redis is unavailable the app shows no indicators.

## The web app's connection

`apps/web/src/core/realtime`: `ActivitySubscription` opens one EventSource per own,
non-impersonated session from the signed-in layout; `listenToActivity` reads its frames against
the shared schemas and drops replayed duplicates. Each change invalidates the TanStack Query reads
the app's `affectedReads` names for its kind (`apps/web/src/app/realtime-reads.ts`), so pages on screen
refetch and cached ones refresh when next shown. A `reset` refreshes every cached read except the
session. Reading a Post (`posts.unread.changed`) and reading a Message (`unread.changed`) each refresh only their own
feature. `unauthorized` reloads the session and rechecks the current page (`reauthenticate()`).

## Notification behavior

- In the visible current Conversation, activity refreshes the timeline. The existing
  signed rendered-history token advances the read cursor and acknowledges pending
  Message notifications through that sequence.
- Elsewhere in a visible app, a linked toast acknowledges delivery without marking the
  Conversation read. Browser Web Locks and local storage deduplicate across tabs where
  available. Hidden tabs defer feedback and never acknowledge merely receiving an event.
  Deferred toasts expire at the server-supplied push deadline; returning later does not present
  the stale alert.
- After an eight-second grace period, the worker sends Web Push if no visible
  handling acknowledgement or authoritative read cursor makes it unnecessary. Handling on any
  device suppresses fallback across that User's devices. Web Push still requires an
  active subscription; in-app feedback does not. This grace-and-fallback behavior applies
  to Messages.
- Admin broadcasts retain direct bulk Web Push, with the low-level sender limiting
  concurrent provider calls. With Redis configured, they also queue in-app feedback with
  no outbox push fallback, so dispatch cannot send a second push. Broadcasts can produce
  both push and visible feedback; they do not use Message-style push suppression. Members
  without push subscriptions can still receive queued in-app feedback. Deferred broadcast
  toasts expire eight seconds after creation.
- Acknowledgement-versus-push races, or a crash after provider acceptance but before
  recording success, can cause a duplicate. The stable notification tag helps browsers
  replace duplicates. Provider acceptance cannot establish that the operating system displayed
  a notification.

Unread state propagates across tabs/devices, including sending a Message. Post publication,
editing and unpublication refresh the feed and badges without exposing Draft content.
Calendar changes refresh Home and Events for affected readers. The activity carries no Event details.
A one-shot timer handles the 30-day unread horizon and future publication timestamps.
Refreshing an older Message-history page preserves that window, composer and scroll;
new activity offers a link to the current Conversation.

A Comment or Reaction queues a content-free `discussion.changed` for the acting User alone. It names the
Post or Event, so their other tabs refresh only that discussion. The tab that made the change names itself in the `X-Hub-Tab`
header, which comes back as `sourceTab`. It has already applied the change, so it doesn't read the discussion
again. Telling every reader would send one delivery each on every click, so other readers see changes when an
open discussion refreshes every 30 seconds or they revisit the page. Feed counts update on the next feed read.

## Tests

[`activity.test.ts`](../../apps/api/test/activity.test.ts) covers delivery end to end over the API
with real PostgreSQL and Redis, and skips when either is missing. Transport and worker tests sit
beside their modules in [`core/realtime`](../../apps/api/src/core/realtime).
`deploy/local-stack.sh validate` checks streaming, restarts, two runners and a Redis outage through
the proxy.
