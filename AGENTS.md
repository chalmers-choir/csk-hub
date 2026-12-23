# Agent instructions

Follow the same documentation as everyone else. Start at `CONTRIBUTING.md`, and use
`docs/development/README.md` to pick the guides that match the task. Read `docs/development/code-style.md`
before writing or reviewing code. Don't load every guide for every task. This file holds only what is
specific to agents.

## Checks

`docs/development/testing.md` describes the checks. In addition:

- Run the checks that cover the change, not the whole pipeline after every edit.
- Run `bun run pr` before handing work back.
- Ask the user before running `bun run pr:full`, and run it only when they agree or ask for it,
  typically once before opening a PR. Never run it to check a fix to one failing test.
- When something fails, fix it and rerun only that part. A failure unrelated to the change, such as a
  busy port or a missing local service, is an environment problem: fix or report it, do not rerun
  everything.

## Decisions

You may draft an ADR, but a conversation with you does not replace the team's discussion. Keep
references to a draft within its branch and PR; see the
[issue tracker guide](https://github.com/chalmers-choir/.github/blob/main/docs/issue-tracker.md#linking-to-decisions).

## Agent skills

### Issue tracker

Issues live in GitHub Issues for chalmers-choir/csk-hub (via the `gh` CLI). See the shared
[issue tracker guide](https://github.com/chalmers-choir/.github/blob/main/docs/issue-tracker.md).

### Triage labels

Default vocabulary: the five canonical roles, each label string equal to its name. See
[triage labels](https://github.com/chalmers-choir/.github/blob/main/docs/issue-tracker.md#triage-labels).

### Domain docs

Single-context layout: `docs/domain/glossary.md` + `docs/adr/`. See `docs/agents/domain.md`.
