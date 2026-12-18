# CSK Hub changelog

User-visible changes, newest first, in the style of [Keep a Changelog](https://keepachangelog.com/).
Each release is headed `## vX.Y.Z — YYYY-MM-DD`; the release workflow copies that section into the
GitHub Release. See "Releasing" in [deploy/README.md](deploy/README.md#releasing).

## Unreleased

## v0.1.1 — 2026-12-18

A security update for self-hosting Hub next to other apps on the same domain.

### Before upgrading

- Everyone is signed out once and signs in again.

### Security

- Over HTTPS, Hub's sign-in cookies are now `__Host-` cookies, so another site under the same
  parent domain cannot set or overwrite them. Everyone is signed out once after the upgrade.

## v0.1.0 — 2026-12-18

The first organised beta of CSK Hub, and the first release published as images for self-hosting.
Members can follow News, Events and the rehearsal schedule, message each other and manage their
profile. Administrators manage the organisation, groups, Events and the apps that sign in through
Hub.

### Before upgrading

- **New hosting layout.** Hub now runs as two images, `csk-hub-api` and `csk-hub-web`, with
  PostgreSQL, Redis and a one-shot migration job. See the stack in `deploy/compose.yml`.
- **Configuration.** The web image has the VAPID public key built in, so the stack's
  `VAPID_PUBLIC_KEY` must match the repository variable the release was built with. The API
  connects as a data-only role: set `POSTGRES_APP_PASSWORD` as well as `POSTGRES_PASSWORD`.
- **New environment.** Run `bun cli.js org bootstrap` and `bun cli.js admin bootstrap` once in
  the api container to create the organisation and the first administrator.

### For members

- Read, search and page through the News feed. Unread Posts and Messages are marked in the
  navigation, the inbox and the home page.
- See upcoming Events and the rehearsal schedule, and respond to Events.
- Send Messages in conversations that update live, with notifications and older messages loaded
  in place.
- Edit your profile, choose the theme and the quick-access bar on phones, and get a warning
  before leaving a form with unsaved changes.

### For administrators

- Manage the organisation, groups, memberships and appointments on dedicated Admin pages.
- Create and edit Events and the rehearsal schedule. Draft, publish and unpublish Posts for a
  group and its chosen audience, edited together.
- Register the apps that sign in through Hub (OpenID Connect) and choose which login claims each
  receives, including Bookie, Utantill and Klokkylen access.
