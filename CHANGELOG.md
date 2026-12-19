# CSK Hub changelog

User-visible changes, newest first, in the style of [Keep a Changelog](https://keepachangelog.com/).
Each release is headed `## vX.Y.Z — YYYY-MM-DD`; the release workflow copies that section into the
GitHub Release. See "Releasing" in [deploy/README.md](deploy/README.md#releasing).

## Unreleased

### For administrators

- **Utantill access control.** Admins can enable the new Utantill access control claim group on an
  OIDC client. It releases `https://chalmerssangkor.se/claims/utantill-roles` with `utantill-admin`
  for active Hub Admins, so Utantill can grant editing through Hub instead of its bootstrap editor
  email.

### For deployers

- The web build no longer has the VAPID public key built in: the browser reads it from the API
  (`GET /api/v1/account/push-subscriptions/public-key`). Changing the VAPID key pair needs only the
  API's environment, and the `VITE_VAPID_PUBLIC_KEY` build variable (in Vercel and as a build
  argument) is no longer used. Keeping the same key pair keeps existing subscriptions.
- `GET /api/health` answers 200 with `{"status":"ok","version":…}` once the database answers, and
  503 before. The API image's healthcheck uses it instead of `/api/auth/ok`.
- `bun run db:migrate` runs migrations in the API image, the same command as every CSK app.
  `bun cli.js migrate --yes` still works, so existing stacks need no change.
- `deploy/publish-image.sh`, `deploy/deploy-image.sh` and `deploy/stack.env.example` are gone:
  releases build through the shared release workflow and deploy through csk-infra, whose
  `base/csk-hub/compose.yml` and `stack.env.example` replace them. `deploy/compose.yml` now only
  runs the local stack.
