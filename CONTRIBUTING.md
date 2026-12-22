# Contributing to CSK Hub

See the [README](README.md) for local setup and checks.
We track work in [GitHub Issues](https://github.com/herr-ek/csk-hub/issues).

## Which guide to read

Read the guides and sections relevant to the task. Follow their conventions when
changing the code they cover; loading every guide before every edit is unnecessary.

| Task | Guide |
| --- | --- |
| Writing or reviewing code, naming files or migrations, writing comments | [Code style](docs/code-style.md) |
| Adding or reorganizing modules, changing dependencies, composing screens, choosing tests | [Codebase structure](docs/codebase-structure.md) |
| Adding or changing an HTTP route or reviewing the generated contract | [HTTP API](docs/http-api.md) |
| Adding a web page, route, screen query or write; changing the session or navigation | [Web shell](apps/web/src/app/README.md) |
| Adding or running browser journeys (Playwright) | [Browser journeys](e2e/README.md) |
| Adding user-facing copy, changing translations or locale behavior | [Internationalization](apps/web/src/core/i18n/README.md) |
| Changing database connections or TLS policy | [Database infrastructure](apps/api/src/core/db/README.md) |
| Running or changing migrations, Studio, or seeding | [Database operations](apps/api/src/cli/README.md) |
| Packaging, the Compose stack or releasing | [Deployment](deploy/README.md) |
| Changing domain concepts or making architectural decisions | [Glossary](GLOSSARY.md), applicable [ADRs](docs/adr/), and the ADR guidance below |
| Adding or migrating application authorization | [Application authorization](docs/authorization.md), and [authz interface](apps/api/src/core/authz/README.md) |
| Working on a feature with its own guide | That feature's `README.md`, such as [rich text](apps/web/src/features/rich-text/README.md) |

## Architectural decision records

We use [ADRs](docs/adr/) to remember important architectural decisions and why
we made them. Write an ADR only when all three conditions hold.

- **Hard to reverse.** Changing course would require a migration, a contract
  change, or rework across features.
- **Surprising without context.** A reader might undo the decision without
  knowing why we made it.
- **A real tradeoff.** The team considered a reasonable alternative.

For product behaviour a revert can undo, such as notification triggers, copy,
or defaults, agree in the issue or PR and explain the reasoning next to the code.

Feel free to draft an ADR before the team has discussed it.
Before merging, the team should have discussed and agreed on the decision.
A merged ADR means that discussion has happened, wherever it took place.
A conversation with your agent doesn't replace the team discussion.

Keep ADRs short: explain what we decided, why, and any tradeoffs worth knowing
about. Use issues for planning future work.

Until the ADR is merged to `master`, keep references to it within the branch
and its PR. Elsewhere, including issues and other PRs, link to the discussion
or introducing PR instead. Once merged, link directly to the ADR on `master`.
