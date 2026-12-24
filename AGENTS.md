# Agent instructions

## Shared instructions

Before you start, read the instructions that all CSK repositories share. They aren't in this repository, so
fetch them:

```sh
curl -fsSL https://raw.githubusercontent.com/chalmers-choir/.github/main/AGENTS.md
```

If the network is blocked, ask for permission to run it. If you still can't read them, say so and continue
with this file.

## This repository

Start at `CONTRIBUTING.md`, and use `docs/development/README.md` to pick the guides that match the task.
Read `docs/development/code-style.md` before writing or reviewing code.

Domain docs: `docs/domain/glossary.md` and `docs/adr/`.

## Checks

`docs/development/testing.md` describes the checks. In addition:

- Run the checks that cover the change, not the whole pipeline after every edit.
- Run `bun run pr` before handing work back.
- Ask the user before running `bun run pr:full`, and run it only when they agree or ask for it,
  typically once before opening a PR. Never run it to check a fix to one failing test.
- When something fails, fix it and rerun only that part. A failure unrelated to the change, such as a
  busy port or a missing local service, is an environment problem: fix or report it, do not rerun
  everything.
