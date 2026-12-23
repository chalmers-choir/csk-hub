# CSK Hub documentation

Pick the row that matches what you want to do.

| I want to | Start here |
| --- | --- |
| Get the application running | [Getting started](getting-started.md) |
| Understand how the application works | [Architecture](architecture/README.md) |
| Understand choirs, Positions, Events and the words we use | [Domain](domain/README.md) |
| Make a change | [Development](development/README.md) |
| Configure, deploy or look after a running Hub | [Operations](operations/README.md) |
| Know why something was decided | [Decisions](adr/README.md) |

## Suggested reading for a new developer

1. [Getting started](getting-started.md): run the app with demo data and click around.
2. [Domain overview](domain/README.md): the handful of ideas everything else builds on.
3. [Architecture overview](architecture/README.md): the parts, and where code belongs.
4. [Development guides](development/README.md): find the one for your first change.

## Look it up in the code

These facts have an executable source, so the documentation doesn't repeat them.

| For | Look at |
| --- | --- |
| Pages and their paths | [`apps/web/src/app/routes`](../apps/web/src/app/routes) |
| HTTP endpoints and schemas | [`apps/api/openapi.json`](../apps/api/openapi.json) |
| Tables, columns and relations | [`apps/api/src/core/db/schema`](../apps/api/src/core/db/schema) |
| Exact permission rules | [`apps/api/src/core/authz`](../apps/api/src/core/authz), the `*-policies.ts` files and their tests |
| Groups and Positions CSK has | [`catalogue.ts`](../packages/shared/src/core/org-structure/catalogue.ts) |
| Environment variables | [`.env.example`](../.env.example) and [`env.ts`](../apps/api/src/core/config/env.ts) |
| Commands | [`package.json`](../package.json) and `bun run ops --help` |
| What each release contained | [GitHub Releases](https://github.com/chalmers-choir/csk-hub/releases) |

## Beside the code

A few modules have a README of their own, for detail you need only while editing them.

| Module | What its README covers |
| --- | --- |
| [Rich text](../apps/web/src/features/rich-text/README.md) | Using the editor in a feature, and adding a node or mark |
| [User preferences](../apps/api/src/core/preferences/README.md) | Adding a preference without breaking older rows |
| [OIDC integrations](../apps/api/src/core/auth/oauth/README.md) | Login Claims and API Scopes for applications that sign in through Hub |
| [Organisation model cutover](../apps/api/scripts/ops/README.md) | Upgrading a database from before the 2026 organisation redesign |

## Elsewhere in the organisation

| Repository | Owns |
| --- | --- |
| [`.github`](https://github.com/chalmers-choir/.github) | [Releasing](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md), versions and the shared workflows |
| [`csk-infra`](https://github.com/chalmers-choir/csk-infra) | [Production and staging](https://github.com/chalmers-choir/csk-infra/blob/main/docs/README.md): servers, secrets, PostgreSQL, deployments |
| [`csk-shared`](https://github.com/chalmers-choir/csk-shared) | Packages used by several CSK applications |

Writing or moving documentation? See [the conventions](../CONTRIBUTING.md#writing-documentation).
[`docs/agents`](agents) configures AI agents' tooling and has nothing you need to read.
