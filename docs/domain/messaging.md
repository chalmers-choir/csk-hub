# Messaging

Private Conversations between members. Terms are in the [glossary](glossary.md#messaging).

## Rules

**Direct Conversations.** Two active Users share exactly one, however it was started. Starting a
Conversation opens or creates the unique pair without sending a Message. Empty Direct Conversations
stay out of both inboxes until the first Message is sent; typing in an empty Direct Conversation does not
broadcast a typing indicator. After one of them is erased, the
other can read it but not write.

**Group Conversations.**

- Any active member can add people, add someone back, and rename it. Creating it gives no special rights.
- Joining or rejoining gives access to the whole history, and it counts as read.
- Someone who leaves keeps reading what was there when they left, and the current name, but no later
  Messages and no member list. [ADR 0006](../adr/0006-group-departure-preserves-visible-history.md)
  explains why.
- It can be created without a Message. An empty one is kept, and a former member can't revive it.
- One request adds at most 100 people. That limits the request, not the Conversation.

**Unread.** The navigation's badge counts Conversations with unread Messages, not Messages. For
notifications, see [notification behaviour](../architecture/realtime.md#notification-behavior).

**Read Receipts.** Everyone who shares Read Receipts sees each other's avatar at the latest Message
that person has read, whoever wrote it. In a Group Conversation, tap a Message or its avatars for the
names of everyone who has read it. Opening a Conversation or sending a Message advances
the same read position. A participant's starting position on joining or rejoining doesn't count
as a receipt for earlier Messages. Former participants can't see or share receipts. Turning off
Read Receipts in Account settings hides them in both directions across all Conversations, including
older Messages. Unread counts still work.

**Replies and reactions.** Only people who can send a Message can reply or react. A reply points
to an earlier sequence in the same Conversation. The preview comes from the original on each
read, so Erasure removes its author's name there too. Each participant can leave one reaction
per Message, replace it or remove it. Any single standard Unicode emoji is valid; the quick
choices are shortcuts, not an allowlist. A former participant sees only remaining reactions made
before leaving.

**Being an Admin gives no access** to Conversations they aren't in.

## Sending a Message

A person can press Send twice, lose the connection, or send at the same moment as someone else. The
`sending` module makes sure that one intended Message becomes exactly one Message, in one order.

**Send only through its two commands**, `sendMessage` and `startDirectConversation`. Never call
`append-message.ts` or `direct-recipient.ts` from outside it. Both commands take the context first and
work out the sender from it, never from input.

| Mechanism | What it protects |
| --- | --- |
| Lock and unique index on the pair of Users | Two people get one Direct Conversation, even if both send first at once. |
| Lock on the Conversation row, and its `next_message_sequence` | Messages in a Conversation have one gapless order. |
| Lock and unique index on sender and key | Retrying a send never creates a second Message. |
| Lock on the other User's row | A Message can't slip through while they are being deactivated. |
| One transaction | The Message, the sender's read position and the queued notifications are saved together or not at all. |

The locks are narrow: a send waits only for the same pair, Conversation or key.

The order matters. The sender's key is locked first, then the Conversation. For a Group Conversation,
permission is checked after both locks and before looking for a retry. Leaving takes the same Conversation
lock, so a departure and a send at the same time have one clear order.

### Idempotency keys

The web app creates a UUID for each Message a person means to send. It shows the Message at once and keeps
it, with its key, until the Conversation includes it. A failed one stays in the Conversation to be sent
again or removed, until the page is reloaded. A Conversation tells its reader the keys of their own Messages,
so a stored one replaces the one on screen. A key belongs to its sender across all Conversations
([ADR 0016](../adr/0016-message-idempotency-is-per-sender.md)):

| The key was used before | Result |
| --- | --- |
| For the same Conversation, text and reply target | The original Message is returned. Nothing is notified again. |
| For anything else | Refused with `idempotency-key-reused`. |

Creating a Group Conversation uses a key the same way, compared with the original name and members. Renaming
it or changing its members later doesn't affect that comparison.

## Encryption

The text of a Message is encrypted in the database, with
[a key that only the API has](../operations/configuration.md#message-encryption). It protects a copy of the
database, not against someone who runs Hub, so never call it end-to-end encryption
([ADR 0020](../adr/0020-messages-are-encrypted-with-a-key-on-the-server.md)).

- **Read and write `message.text` only through `model/message-text.ts`.** The database refuses plain text.
- **Don't store the text anywhere else.** The delivery outbox holds only the Conversation and sequence, and
  `withMessageText` adds the text when a toast or push notification is sent.
- Group names, participants, times, reactions, read positions and reply targets aren't encrypted.

## Working in the code

The API side is [`features/messaging`](../../apps/api/src/features/messaging), the screens are in the web
app's [`features/messaging`](../../apps/web/src/features/messaging), and the rules both use are in
[`features/messaging/model`](../../packages/shared/src/features/messaging/model) in the shared package.

| To change | Look in |
| --- | --- |
| Sending, ordering or retries | `sending/` |
| Creating, adding to, renaming or leaving a Group Conversation | `group-conversations/` |
| What a screen shows | `read-models/`, one read per screen |
| Who receives live updates, and notification text | `activity/` |
| How the text is encrypted | `model/message-text.ts`, and `core/encryption` |
| Limits on a Message or a name | The shared package |

- Operations take a `MessagingContext`, and check `app.access` again inside their transaction.
- Expected refusals are `MessagingAccessError`s, which the routes answer with stable codes. Other errors
  propagate and are logged.
- Reads take no locks. A Group Conversation's page is read from one snapshot, so the point where the viewer
  left can't move during the read.
- A reaction refreshes only its Message, and a receipt only the read positions of its Conversation. Neither
  changes the inbox order or sends a notification.
