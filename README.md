# CSK Hub

CSK Hub is the internal web application for Chalmers Sångkör (CSK): the member directory, news,
the event calendar with rehearsals and responses, conversations, and the administration of choirs,
committees and Positions. It is also the sign-in provider for CSK's other applications.

## Where to start

| I want to | Go to |
| --- | --- |
| Run the application on my machine | [Getting started](docs/getting-started.md) |
| Find any other documentation | [Documentation home](docs/README.md) |
| Contribute a change | [Contributing](CONTRIBUTING.md) |

With Bun, Docker and OpenSSL installed, [getting started](docs/getting-started.md) takes you from
a clone to a signed-in demo account.

## What it is built with

The repository is a Bun workspace. The API and the web app build and deploy independently.

| Path | Contents |
| --- | --- |
| [`apps/api`](apps/api) | Hono API on Bun, with Better Auth, Drizzle ORM and PostgreSQL |
| [`apps/web`](apps/web) | React single-page app built with Vite, TanStack Router and TanStack Query |
| [`packages/shared`](packages/shared) | Domain types and validation that both apps run |
| [`packages/api-client`](packages/api-client) | TypeScript client generated from the API's OpenAPI contract |
| [`deploy`](deploy) | Dockerfile and Compose stacks |
| [`e2e`](e2e) | Playwright browser journeys |

The [architecture overview](docs/architecture/README.md) explains how they fit together.

## Releases

[GitHub Releases](https://github.com/chalmers-choir/csk-hub/releases) hold the technical history,
and members read what's new at `/changelog` in the app. To make a release, see
[releasing CSK Hub](docs/operations/deployment.md#releasing).
