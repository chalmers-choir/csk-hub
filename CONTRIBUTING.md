# Contributing to CSK Hub

New here? [Get the application running](docs/getting-started.md) first. We track work in
[GitHub Issues](https://github.com/chalmers-choir/csk-hub/issues).

## Making a change

1. **Find the relevant guide.** [What are you changing?](docs/development/README.md) maps each kind
   of change to the guide for it. Read the ones that apply; you don't need them all.
2. **Use the domain's words.** Code, tests, issues and copy use the terms in the
   [glossary](docs/domain/glossary.md).
3. **Test it.** Run the affected tests while you work and `bun run pr` before you ask for review.
   See [which checks to run](docs/development/testing.md#which-checks-to-run).
4. **Update the documentation** that your change makes untrue, in the same PR. See
   [writing documentation](#writing-documentation).
5. **Open a PR** against `master`. Say in it whether reviewers need `bun install` or
   `bun run ops migrate --yes`. To try it on a real deployment, use
   [shared dev](docs/operations/deployment.md#preview-a-pr-on-shared-dev).

Ordinary PRs need no release edits; [releasing](docs/operations/deployment.md#releasing) is its own
step.

## Architectural decisions

A decision that is hard to reverse, surprising without context and a real tradeoff gets an
architecture decision record (ADR). Draft one whenever you like, but the team agrees on the decision
before it merges. See [when and how to write an ADR](docs/adr/README.md#writing-an-adr).

## Writing documentation

Follow the organisation's
[documentation conventions](https://github.com/chalmers-choir/.github/blob/main/docs/documentation.md).
In Hub:

- How it works goes in `docs/architecture`, what CSK means by it in `docs/domain`, how to change it in
  `docs/development`, how to run it in `docs/operations`, and why we chose it in `docs/adr`.
- Facts with an [executable source](docs/README.md#look-it-up-in-the-code) aren't repeated in the docs.
- List a README that lives beside the code in the [documentation home](docs/README.md#beside-the-code).
