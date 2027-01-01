# Architecture decision records

An ADR records an important decision and why we made it. It is history: it explains the reasoning at
the time, while the [architecture](../architecture/README.md) and [domain](../domain/README.md) pages
describe how things are now.

## Decisions

| ADR | Decision | Status | Current behaviour |
| --- | --- | --- | --- |
| [0001](0001-defer-choir-and-group-modelling.md) | Defer choir and group modelling | Superseded | [Groups are modelled](../domain/organisation.md); see 0017 |
| [0002](0002-soft-deactivation-with-erasure-as-exception.md) | Deactivate by default, erase as the exception | Accepted | [Deactivated User and Erasure](../domain/glossary.md) |
| [0003](0003-inactive-users-ride-on-the-admin-plugin-ban-fields.md) | A Deactivated User is a banned User in Better Auth | Accepted | As decided |
| [0004](0004-member-locale-default-with-browser-overrides.md) | A saved locale is a default, and each browser may differ | Accepted | [Internationalization](../development/internationalization.md) |
| [0005](0005-post-content-is-stored-as-the-editor-document.md) | Store Post content as the editor's document | Accepted | [Rich text](../../apps/web/src/features/rich-text/README.md) |
| [0006](0006-group-departure-preserves-visible-history.md) | Leaving a Group Conversation keeps earlier history | Accepted | [Messaging](../domain/messaging.md) |
| [0007](0007-application-authorization-uses-domain-policies.md) | Authorize with policies per action | Accepted | [Authorization](../architecture/authorization.md) |
| [0008](0008-login-claims-and-api-scopes.md) | Login claims and API scopes are separate | Accepted | [OIDC integrations](../../apps/api/src/core/auth/oauth/README.md) |
| [0009](0009-better-auth-stays-outside-the-api-contract.md) | Better Auth stays outside the API contract | Accepted | [HTTP API](../development/http-api.md#authentication-endpoints) |
| [0014](0014-bun-workspace-with-independent-api-and-web-apps.md) | Independent API and web apps in a Bun workspace | Accepted | [Architecture](../architecture/README.md) |
| [0015](0015-real-time-delivery-runs-in-a-worker-inside-each-api-process.md) | Deliver real-time events from a worker in each API process | Accepted | [Real-time delivery](../architecture/realtime.md) |
| [0016](0016-message-idempotency-is-per-sender.md) | A Message's idempotency key is unique per sender | Accepted | [Messaging](../domain/messaging.md#sending-a-message) |
| [0017](0017-position-appointments-grant-membership.md) | Position appointments grant Group Membership | Accepted | [Organisation](../domain/organisation.md) |
| [0018](0018-admins-may-delete-history.md) | Admins may delete history | Accepted | [A member's history](../domain/organisation.md#correcting-history) |
| [0019](0019-association-membership-is-separate-from-hub-access.md) | Association membership is separate from Hub access | Accepted | [Leaving CSK](../domain/organisation.md#leaving-csk) |
| [0020](0020-messages-are-encrypted-with-a-key-on-the-server.md) | Encrypt Messages with a key on the server | Accepted | [Messaging](../domain/messaging.md#encryption) |
| [0021](0021-erasure-keeps-participation-without-the-person.md) | Erasure keeps Memberships and appointments without the person | Accepted | [Leaving CSK](../domain/organisation.md#leaving-csk) |
| [0022](0022-the-change-log-compares-records-and-is-erased-with-the-person.md) | The change log compares records, and is erased with the person | Accepted | [The change log](../domain/organisation.md#the-change-log) |

Every decision except 0001 is in effect in the code. There are no ADRs 0010–0013.

## Writing an ADR

Write one only when all three hold:

- **Hard to reverse.** Changing course would require a migration, a contract
  change, or rework across features.
- **Surprising without context.** A reader might undo the decision without
  knowing why we made it.
- **A real tradeoff.** The team considered a reasonable alternative.

For product behaviour a revert can undo, such as notification triggers, copy,
or defaults, agree in the issue or PR and explain the reasoning next to the code.

Keep it short: what we decided, why, and any tradeoffs worth knowing about. Use issues for planning
future work. Take the next free number, checking open PRs too, and add a row to the table above.

### From draft to decision

Feel free to draft an ADR before the team has discussed it.
Before merging, the team should have discussed and agreed on the decision.
A merged ADR means that discussion has happened, wherever it took place.
A conversation with your agent doesn't replace the team discussion.
Mark it `status: accepted` when it merges.

Until the ADR is merged to `master`, keep references to it within the branch
and its PR. Elsewhere, including issues and other PRs, link to the discussion
or introducing PR instead. Once merged, link directly to the ADR on `master`.

When a later decision replaces one, set `status: superseded` in the old file, link to the new one, and
leave the rest of the text as it was.
