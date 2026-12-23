# Push notifications

`@/core/notifications` stores browsers' Web Push subscriptions and sends push messages. Features
decide who is notified, authorize the actor and own the screens. To configure keys, see
[configuration](../operations/configuration.md#push-notifications).

There are two ways to notify, and most features want the first:

- **Queue activity** with a notification body, through [real-time delivery](realtime.md). People with
  Hub open see it there; the others get a push after a short grace period, with retries. Messages
  work this way, and it needs Redis.
- **Send directly** with the functions below. Admin broadcasts and the test notification in settings
  do this. A broadcast also queues in-app feedback when Redis is configured, but never a second push.

## Adding notifications to a feature

Notify from the feature's server-side write path, and keep these rules:

- The feature decides who is notified and authorizes the actor; this module only delivers.
- Send after the write has committed, so slow or failed delivery never delays or fails the User's action. [Queued activity](realtime.md#using-it-from-a-feature) does this for you.
- Send only when the write created something. An idempotent retry, such as `appendMessage` returning `created: false`, must not notify twice.
- Write the text in each recipient's Language ([ADR 0004](../adr/0004-member-locale-default-with-browser-overrides.md)): group recipients by their locale and send each group its own body.
- Set `url` to the item's permalink and `tag` to `<feature>:<id>`.

Before notifying on an event the product treats as silent, such as editing or republishing a Post, get the team’s agreement in the issue or PR.

## Sending directly

Import the smallest delivery operation that matches the feature's audience:

```ts
import { sendToAll, sendToUser, sendToUsers } from "@/core/notifications";

const oneUser = await sendToUser(database, userId, {
  body: "Rehearsal starts in 30 minutes.",
});
const selectedUsers = await sendToUsers(database, userIds, {
  body: "The venue has changed.",
  url: "/events/42",
});
const everyone = await sendToAll(database, {
  body: "The event calendar has been updated.",
  tag: "events:calendar",
});
```

Call these only from server-side feature code, after the feature has authorized the actor and validated its input. The broadcast routes require `notification.broadcast` before selecting recipients or sending notifications.

## Delivery result

All send functions resolve to `NotificationDeliveryResult` ([`types.ts`](../../apps/api/src/core/notifications/types.ts)).

`accepted` counts subscriptions whose push provider accepted the notification. `failed` counts subscriptions that did not accept it. A successful result means at least one active subscription accepted the notification; it does not guarantee every selected device received it. `failureCategories` contains only sanitized counts such as `timeout`, `providerRejected`, or `bookkeeping`; it never includes endpoints, keys, or message text. Features show accepted/attempted counts and handle the returned error code. Notifications use the supplied `title` and `body`. When the title is omitted or empty, it defaults to the application name, `CSK Hub`.

A notification may carry a `url`: a same-origin path, such as `/news/<id>`, that clicking it opens, focusing an open app window when there is one. Any other value throws before delivery. A `tag`, conventionally `<feature>:<id>`, makes a newer notification replace an older one with the same tag instead of stacking.

## Subscriptions

User subscription setup belongs in account settings. Features that only send notifications should not register service workers or write `push_subscription` rows directly.

The browser's PushManager subscription is separate from the current User's server-side binding. Settings must confirm that the endpoint has an active row for the signed-in User before showing notifications as enabled. If a browser subscription exists without that binding, an explicit reconnect action rebinds it to the current User; never return or display the previous owner's identity. Logout attempts to remove that browser endpoint's binding before signing out. Push discovery or revocation errors never prevent sign-out: if server revocation fails after browser discovery, browser unsubscribe is attempted as a fallback. If both fail, the binding may remain active; logout does not guarantee push revocation. A confirmed binding owned by someone else is left untouched.

Logout waits at most two seconds for push cleanup before starting sign-out. After
that deadline, late cleanup results cannot start further browser cleanup operations;
requests already in flight may still complete.

Subscriptions are runtime-validated before registration, rebinding, and delivery.
Public encryption keys must encode a valid uncompressed P-256 point.
Supported provider hosts are `fcm.googleapis.com`, `push.services.mozilla.com`,
`push.apple.com`, and `notify.windows.com` (including subdomains for the latter
three). HTTPS is required; credentials, fragments, nondefault ports, and hosts
outside this list are rejected. Channel paths and tokens are opaque to the app;
the provider validates them. This includes WNS root-path URLs.

Edge on Windows uses WNS ([Microsoft's policy documentation](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-policies/forcebuiltinpushmessagingclient)).
WNS channel URLs may contain a token at the root path ([WNS URL guidance](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/push-notifications/wns-overview)).

Settings distinguishes a confirmed binding, an absent binding, an unsupported
endpoint, and a failed lookup. Unsupported endpoints offer explicit browser
removal. Failed lookups remain unknown and offer retry and browser removal;
network errors never imply that ownership was checked. Focus refreshes recheck
ownership and reuse the service-worker registration, registering only if missing.
Already-granted permission does not trigger another permission request.

Expanding the supported provider list does not reactivate subscriptions that were disabled as invalid;
an explicit reconnect validates and reactivates them.

Deactivated Users are excluded from broadcast, selected-User and direct Web Push
delivery, in-app notifications, and the recipient picker. Push selection requires
an active User (`banned` false or null) and an active subscription. When a device
waits for a push worker, both checks run again before the request starts. The
in-app worker rechecks account status at delivery. Provider requests already in
flight can still reach a device. Reactivation restores eligibility for future
notifications on existing active bindings. Disabled bindings stay disabled.

## Delivery and failures

When a provider returns HTTP 404 or 410, or stored subscription data fails validation, this module marks that subscription disabled so future sends skip it. It also tracks delivery timestamps and atomically increments failure counts in SQL, avoiding lost increments from concurrent sends. Sanitized failure counts are logged without endpoint, key, or message contents. Features must not mutate those lifecycle fields directly.

Provider sends use concurrency capped at five, a 7-second socket inactivity timeout,
and a 10-second overall deadline per send. Each attempt uses its own HTTPS agent.
Deadline expiry closes its sockets. Every eligible subscription is attempted.
Total delivery time grows with the number of subscriptions, roughly 12 seconds per
group of five at worst, excluding database queries and scheduling overhead.

Lifecycle bookkeeping is best effort, with a 2-second wait limit per update.
Provider acceptance remains acceptance even if that write fails or times out;
a sanitized `bookkeeping` diagnostic records the problem without triggering a resend.

## Finding subscribed Users

`listUsersWithActiveSubscriptions(database, search)` returns up to 25 active Users with active subscriptions, filtered by name or email. It is intended for an authorized recipient picker. Keep its result inside server-authorized feature flows because it exposes User names and email addresses.
