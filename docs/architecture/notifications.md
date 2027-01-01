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
- Leave private text out of the queue. Name the item in the change, and add its text in the delivery policy's `withContent`, as Messages do.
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

A notification without a `title` gets the application's name. `url` must be a path in Hub, such as
`/news/<id>`; anything else throws before delivery. Clicking the notification opens it, in an open Hub
window when there is one. A newer notification replaces an older one with the same `tag`.

### Delivery result

All send functions resolve to `NotificationDeliveryResult`
([`types.ts`](../../apps/api/src/core/notifications/types.ts)). `accepted` and `failed` count
subscriptions, and `success` means that at least one push provider accepted the notification. That
doesn't guarantee that every device showed it. `failureCategories` counts failures by kind, without
endpoints, keys or message text, so it is safe to show and log.

## Subscriptions

A browser's own push subscription and Hub's record of who uses it are separate things. Hub's record, the
binding, is a row in `push_subscription`. Only account settings and signing out change bindings; a feature
that sends notifications never does.

- **Settings** show notifications as on only when this browser has an active binding for the signed-in
  User. If the browser is subscribed without one, the User can reconnect it. Never reveal whose it was.
- **A failed lookup is unknown, not off.** Settings then offer to try again or to remove the subscription
  from the browser.
- **Signing out** removes the binding first, but waits at most two seconds and never fails because of it.
  If both the server and the browser fail to remove it, the binding can stay active.
- **Deactivated Users** get no notifications. Reactivating them restores their active bindings.
- **Only known push providers** are accepted: Google, Mozilla, Apple and Microsoft.
  [`subscription-validation.ts`](../../apps/api/src/core/notifications/subscription-validation.ts) has the
  hosts. Allowing another one doesn't revive bindings that were disabled as invalid; the User has to
  reconnect.

## Delivery and failures

- **Gone or invalid subscriptions are disabled.** This happens when the provider answers 404 or 410, or
  the stored data fails validation. Other failures are only counted and never
  enable a disabled subscription again.
- **Five sends run at a time**, each for at most 10 seconds, so a large broadcast takes up to about 12
  seconds per five subscriptions.
- **Accepted stays accepted.** If saving the outcome fails, it is counted as `bookkeeping` and the
  notification isn't sent again.

## Finding subscribed Users

`listUsersWithActiveSubscriptions(database, search)` returns up to 25 active Users with active subscriptions, filtered by name or email. It is intended for an authorized recipient picker. Keep its result inside server-authorized feature flows because it exposes User names and email addresses.
