# CSK Hub changelog

User-visible changes, newest first, in the style of [Keep a Changelog](https://keepachangelog.com/).
Each release is headed `## vX.Y.Z — YYYY-MM-DD`; the release workflow copies that section into the
GitHub Release. See "Releasing" in [deploy/README.md](deploy/README.md#releasing).

## Unreleased

### For deployers

- The web build no longer has the VAPID public key built in: the browser reads it from the API
  (`GET /api/v1/account/push-subscriptions/public-key`). Changing the VAPID key pair needs only the
  API's environment, and the `VITE_VAPID_PUBLIC_KEY` build variable (in Vercel and as a build
  argument) is no longer used. Keeping the same key pair keeps existing subscriptions.
