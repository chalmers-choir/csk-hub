# Push notifications

`@/core/notifications` stores browsers' Web Push subscriptions and sends push messages. Features
decide who is notified, authorize the actor and own the screens. To configure keys, see
[configuration](../operations/configuration.md#push-notifications).

This page is about Hub's own features. Other applications notify
[through the API](#notifications-from-other-applications).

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

Before notifying on an event the product treats as silent, such as editing a Post without a new [mention](#mentions) or republishing it, get the team’s agreement in the issue or PR.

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
`/news/<id>`, or an `https` URL in another CSK application; anything else throws before delivery. Clicking
the notification opens a path in an open Hub window when there is one, and another application beside Hub. A newer notification replaces an older one with the same `tag`.

### Delivery result

All send functions resolve to `NotificationDeliveryResult`
([`types.ts`](../../apps/api/src/core/notifications/types.ts)). `accepted` and `failed` count
subscriptions, and `success` means that at least one push provider accepted the notification. That
doesn't guarantee that every device showed it. `failureCategories` counts failures by kind, without
endpoints, keys or message text, so it is safe to show and log.

## Notifications from other applications

Members turn on push in Hub only. Another CSK application, such as Klokkylen, sends through Hub with its
Service Client. [`features/applications`](../../apps/api/src/features/applications) has the routes, and the
[contract](../../apps/api/openapi.json) their fields.

| The application wants to | Operation | Scope on the Hub API |
| --- | --- | --- |
| Notify Users | `sendApplicationNotification` | `api:csk-hub.notifications.<application>.manage` |
| Save or read a User's notification choices | `saveApplicationNotificationChoices`, `readApplicationNotificationChoices` | The same |
| Find who has a role in an application | `listAccessHolders` | `api:csk-hub.access.read` |

- **The application decides** who is told, what it says and in which language. Each has a scope of its own,
  so none can send as another or change its choices.
- **The application owns the preferences.** It names the categories and shows the switches, then saves each
  User's choices in Hub. Hub applies them when it accepts a notification and doesn't show them in its own
  settings. Users who never chose get what the notification's `enabledByDefault` says.
- **Hub delivers** like [queued activity](realtime.md): a toast for people with Hub open, otherwise a push
  with retries. This needs Redis, so without it the send answers 503 and queues nothing.
- **Repeating a request is safe.** A User is notified once per `idempotencyKey` in the seven days a delivery is
  kept. After a timeout or a 503, send the same request again.
- **The title and body are stored as plain text** for those seven days, and show on lock screens. Leave out
  anything private.
- **The link opens in the same environment** as the Hub that sent it.

To connect an application, register its scope on the Hub API resource and grant it to its Service Client; see
[API Scopes](../../apps/api/src/core/auth/oauth/README.md#api-scopes). Shared DEV registers the scopes and grants
the access and Klokkylen notification scopes when it creates Klokkylen’s Service Client, so the demo can
try notifications. Existing grants and deactivation are left alone on reseeds; other notification scopes
remain ungranted. Service tokens are only checked in a deployed Hub, so a local Hub answers 503.

## Subscriptions

A browser's own push subscription and Hub's record of who uses it are separate things. Hub's record, the
binding, is a row in `push_subscription`. Only account settings and signing out change bindings; a feature
that sends notifications never does.

- **Settings** show notifications as on only when this browser has permission and an active binding for
  the signed-in User. If the browser is subscribed without one, the User can reconnect it. Never reveal whose it was.
- The Settings control and Notifications tab mark a supported device that is known to need setup, and
  the account menu links directly to Notifications. Unknown and unsupported states do not show this reminder.
  The shared status read is scoped to the current session, cached across pages, and rechecked on focus or
  an explicit action, without polling or requesting permission. Only an explicit enable/reconnect action prompts.
- **A failed lookup is unknown, not off.** Settings then offer to try again or to remove the subscription
  from the browser.
- **Signing out** removes the binding first, but waits at most two seconds and never fails because of it.
  If both the server and the browser fail to remove it, the binding can stay active.
- **Deactivated Users** get no notifications. Reactivating them restores their active bindings.
- **Only known push providers** are accepted: Google, Mozilla, Apple and Microsoft.
  [`subscription-validation.ts`](../../apps/api/src/core/notifications/subscription-validation.ts) has the
  hosts. Allowing another one doesn't revive bindings that were disabled as invalid; the User has to
  reconnect.

## Account-wide notification choices

When the device is enabled, Settings → Notifications offers independent **Messages** and **Posts**
switches. Both default to on, including old accounts that lack either field. The switches are
`notifyMessages` and `notifyPosts` in the existing [User Preferences](../../apps/api/src/core/preferences/README.md)
document, updated independently through `GET` and `PUT /api/v1/account/notification-preferences`.
They apply to the member on every device; enabling or disabling a browser's push binding does
not reset them.

- Messages includes Direct and Group Messages and mentions in Messages; Posts includes first
  publications and Post mentions. They control both in-app notification toasts and push.
- The delivery policy reads the current choice before hydrating notification content for SSE or
  a push attempt, including retries. A disabled choice strips notification text and link, not the
  authorized content-free refresh. Plain refresh events require no preference lookup.
- Unread counts, access, message receipts, and live refreshes do not change. Event notices,
  other applications' notifications, admin broadcasts and the settings test remain independent.
- A change affects pending delivery, but cannot recall an alert already streamed to a browser or
  accepted by its push provider.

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

## Mentions

`queueMentions` in `core/realtime/mentions.ts` tells readers that a Post or an Event mentions them. The feature
passes only those who may read it, and delivery checks that again, for every notification that links to a Post or
an Event.

- **A first publication** notifies the mentioned readers, in place of the ordinary notice if they would get one.
- **An edit** of something published notifies only the newly mentioned.
- **A Draft, a recall and a republication** notify nobody about mentions. Neither does a mention of oneself.
- **A Post's notice** names its author only for a personal Post that the author saved. A Group's Post never says who
  wrote it, and an Event's notice names only the Event.
- **A Message** tells a mentioned participant that they were mentioned, in place of its text. In other
  notifications a mention shows a name, and a link to a Post or an Event shows only which of the two it is. Both are
  worked out on delivery, so the outbox holds neither.
