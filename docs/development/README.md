# Development guides

Find your change and read what it points to. For where code belongs in general, see the
[architecture overview](../architecture/README.md).

## What are you changing?

| Task | Guide |
| --- | --- |
| Any code | [Code style](code-style.md) |
| A new module, package or dependency between modules | [Architecture overview](../architecture/README.md) |
| An API route, or a review of the generated contract | [HTTP API](http-api.md) |
| Who may do what | [Authorization how-to](authorization.md), after the [concepts](../architecture/authorization.md) |
| A page, link, write or form in the web app | [Web app](frontend.md) |
| Text that a user sees, or a locale | [Internationalization](internationalization.md) |
| A database table or migration | [Changing the schema](../architecture/data-storage.md#changing-the-schema) and [migration names](code-style.md#database-migrations) |
| Behaviour of Groups, Events, Posts or Conversations | [Domain](../domain/README.md) |
| Something that updates live, or notifies people | [Real-time delivery](../architecture/realtime.md) and [push notifications](../architecture/notifications.md) |
| The rich-text editor | [Rich text](../../apps/web/src/features/rich-text/README.md) |
| A saved user preference | [User preferences](../../apps/api/src/core/preferences/README.md) |
| Notifications from another CSK application | [Notifications from other applications](../architecture/notifications.md#notifications-from-other-applications) |
| Sign-in for another CSK application | [OIDC integrations](../../apps/api/src/core/auth/oauth/README.md) |
| Tests or browser journeys | [Testing](testing.md) |
| The Docker images or Compose stack | [Deployment](../operations/deployment.md) |
| Something an [ADR](../adr/README.md) covers | That ADR, then talk to the team |

## A typical feature, end to end

1. Put shared types and validation in `packages/shared`, if both apps need them.
2. Change the schema and [generate a named migration](../architecture/data-storage.md#changing-the-schema).
3. Write the command or read in `apps/api/src/features/<feature>`, with its
   [permission check](authorization.md) and tests.
4. [Add the route](http-api.md#route-implementation), then run `bun run api:generate` and commit the
   contract and client.
5. [Add the page](frontend.md#adding-a-page), with its queries, mutations and
   [translations](internationalization.md) in every locale.
6. [Add a browser journey](testing.md#adding-a-journey) for the happy path and one refused path.
7. Run `bun run pr`.
