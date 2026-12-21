## Agent skills

Follow `CONTRIBUTING.md`: ADR drafts are welcome before team discussion; a merged
ADR means the team has discussed and agreed on the decision. Keep ADR references within
the introducing branch and PR until the ADR is on remote `master`; see
`docs/agents/issue-tracker.md`.

### Issue tracker

Issues live in GitHub Issues for herr-ek/csk-hub (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary — the five canonical roles, each label string equal to its name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Code conventions

Use the task-based reading index in `CONTRIBUTING.md#which-guide-to-read` to select relevant guides and sections. Read `docs/code-style.md` when writing or reviewing code, and `docs/codebase-structure.md` when adding or reorganizing modules, changing dependencies, composing screens, or choosing tests. Read `apps/web/src/core/i18n/README.md` when adding user-facing copy or changing locale behavior. Follow applicable conventions; do not load every linked guide for every task.

## Releases

Change only `VERSION` to declare a release. Review the PR preview before merging.
Ordinary PRs need no release edits. See [releasing](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md)
and [deployment policy](https://github.com/chalmers-choir/csk-infra/blob/main/docs/deployment-policy.md).

For Hub include `releases/vVERSION.json` with sv, en and de, or apply
`skip-whats-new` for a reviewed exemption. [Announcement format](https://github.com/chalmers-choir/csk-shared/tree/main/packages/release-notes).
Members can revisit history at /changelog.

### Checks

Run the checks that cover the change, not the whole pipeline after every edit:

- While working, run the affected tests from their workspace, e.g. `bun run test src/features/posts`
  in `apps/api` (Bun filters by path or with `-t <name>`), and the affected journeys with
  `bun --env-file=.env run e2e posts`.
- Before handing work back, run `bun run pr` (tests, lint, typecheck, `api:check`).
- Ask the user before running `bun run pr:full`, and run it only when they agree or ask for it,
  typically once before opening a PR. Never run it to check a fix to one failing test.
- When something fails, fix it and rerun only that part: the failing test file, the journeys
  that failed with `bun --env-file=.env run e2e --last-failed`, or the one check (`bun lint`,
  `bun typecheck`). A failure unrelated to the change, such as a busy port or a missing local
  service, is an environment problem: fix or report it, do not rerun everything.
