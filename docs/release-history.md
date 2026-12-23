# CSK Hub changelog

User-visible changes, newest first, in the style of [Keep a Changelog](https://keepachangelog.com/).
Each release is headed `## vX.Y.Z — YYYY-MM-DD`; the release workflow copies that section into the
GitHub Release. See "Releasing" in [deploy/README.md](deploy/README.md#releasing).

## Unreleased

- Maintainers get a thumbs-up on accepted `/deploy` comments and a preview link after verification.

### For maintainers

- After shared dev setup, maintainers with write access can deploy a trusted Hub PR
  by commenting `/deploy` or running the workflow manually. See `deploy/README.md`.

### Deployment

- Administrators can check email, push and live updates in the API startup log. Missing VAPID keys disable push for members. Malformed keys stop startup.

### For members

- **What's new.** After an update, the home page shows a short summary of what has changed, with a
  link to the full release notes. Members can hide it; the link stays at the bottom of the page.
- The flags in the language picker line up with the language names.

### For deployers

- **Breaking: Vercel is no longer supported.** CSK Hub deploys only as the Docker images. The
  Vercel Function, `vercel.json`, the per-request delivery run and the preview-deployment auth
  hosts are gone. `ENVIRONMENT` no longer accepts `preview`, and the API ignores `VERCEL_ENV`,
  `VERCEL_URL` and `VERCEL_BRANCH_URL`.
- The web app no longer loads Vercel Web Analytics, and the privacy notice no longer mentions it.

## v0.5.0 — 2026-12-19

The first release from chalmers-choir/csk-hub. It follows v0.3.1, which production runs and which
was released from liamcco/csk-hub; there are no migrations since. Admins get a claim group for
Utantill. Nothing changes for members.

### For administrators

- **Utantill access control.** Admins can enable the new Utantill access control claim group on an
  OIDC client. It releases `https://chalmerssangkor.se/claims/utantill-roles` with `utantill-admin`
  for active Hub Admins, so Utantill can grant editing through Hub instead of its bootstrap editor
  email.

### For deployers

- **The images move to `ghcr.io/chalmers-choir/csk-hub-api` and `-web`**, published by this
  repository. csk-infra's pins switch owner with this release's deployment PR. If a pull fails with
  "denied", make the new packages public (csk-infra's docs/setup.md).
- `deploy/publish-image.sh`, `deploy/deploy-image.sh` and `deploy/stack.env.example` are gone:
  releases build through the shared release workflow and deploy through csk-infra, whose
  `base/csk-hub/compose.yml` and `stack.env.example` replace them. `deploy/compose.yml` now only
  runs the local stack.

Already released in v0.3.0 and v0.3.1 from liamcco/csk-hub, listed here because this changelog
starts with this release:

- The web build no longer has the VAPID public key built in: the browser reads it from the API
  (`GET /api/v1/account/push-subscriptions/public-key`). Changing the VAPID key pair needs only the
  API's environment, and the `VITE_VAPID_PUBLIC_KEY` build variable (in Vercel and as a build
  argument) is no longer used. Keeping the same key pair keeps existing subscriptions.
- `GET /api/health` answers 200 with `{"status":"ok","version":…}` once the database answers, and
  503 before. The API image's healthcheck uses it instead of `/api/auth/ok`.
- `bun run db:migrate` runs migrations in the API image, the same command as every CSK app.
  `bun cli.js migrate --yes` still works, so existing stacks need no change.
