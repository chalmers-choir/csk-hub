# Getting started

This takes you from a clone to a running Hub with demo data that you can sign in to.

## Prerequisites

[Bun](https://bun.sh/), Docker with Compose, and OpenSSL. Ports 3000, 3101, 5433 and 6379 must be
free.

## Run the application

1. Install the dependencies:

   ```bash
   bun install
   ```

2. Create your environment file and generate two secrets:

   ```bash
   cp .env.example .env
   openssl rand -base64 32
   openssl rand -hex 32
   ```

   In `.env`, put the first value in `BETTER_AUTH_SECRET` and the second in `MESSAGE_ENCRYPTION_KEYS`. The other defaults work as they are:
   the database URL points at the container you start next, and emails are written to the API's log.

3. Start PostgreSQL and Redis:

   ```bash
   docker compose -f deploy/compose.dev.yml up -d
   ```

4. Create the tables and fill them with [demo data](#demo-data):

   ```bash
   bun run ops migrate --yes
   bun run ops seed-demo --yes
   ```

5. Start the API and the web app:

   ```bash
   bun run dev
   ```

6. Open <http://localhost:3000> and pick someone under **Lokal utveckling** on the sign-in page. **Admin**
   lands on Administration, and **Medlem** sees what an ordinary member sees. The other buttons sign in as
   someone in that Position. The interface starts in Swedish; change the language in the corner of the
   sign-in page.

   Only `bun run dev` shows these buttons. The built web app, which every deployment runs, leaves them out.

There is no sign-up page: an [Admin invites every User](domain/glossary.md).

## Optional: live updates

Live Conversations, unread badges and Message notifications need Redis. Uncomment these lines in
`.env` and restart `bun run dev`:

```dotenv
REDIS_URL="redis://localhost:6379"
REDIS_KEY_PREFIX=csk-hub-development
```

The API logs which optional features are on when it starts.
[Configuration](operations/configuration.md) covers email, push notifications and the rest.

## Demo data

`seed-demo` fills every main feature:

- **People:** 100 singers spread over the three Choirs and their Sections, a Deactivated User and someone
  who has left their Choir.
- **Organisation:** every Position and committee this year, with the Boards and committees of the two
  years before.
- **Posts:** some to everyone and some to a Choir, Section, Voice or committee, with Drafts, an edited
  Post and a Recalled Group Post.
- **Events:** four weeks back, with answers and Attendance, and about nine weeks ahead. The demo accounts
  haven't answered the coming ones.
- **Messages:** Direct and Group Conversations between the demo accounts, some unread.

The app has no pages yet for Registrations and Attendance, so those are only in the database.

All accounts have the password `password`:

| Account | Can also use |
| --- | --- |
| `admin@example.com` | everything, as an Admin |
| `webmasteriet@example.com` | the website's administration |
| `konsertmastare@example.com` | Bookie, as First Concert Master |
| `sexmasteriet@example.com` | Klokkylen |
| `medlem@example.com` | nothing more than Hub |
| `singer-001@example.com` to `singer-100@example.com` | the first three are Admins. The Ordförande, Vice ordförande, Sekreterare and CSK's Gigmästare are 011 to 014, and 015 is a Dirigent |

[Shared dev](operations/deployment.md#demo-data-on-shared-dev) has the same
data.

It is safe to run again: it adds what is missing and keeps your edits. To start over, **erasing
everything in your local database**:

```bash
bun run ops reset --yes
bun run ops seed-demo --yes
```

Reset and seeds refuse any database that isn't on your machine. To seed one part at a time, run
`org bootstrap`, `seed-users`, `seed-groups`, `seed-posts` and `seed-events`, in that order. Each needs `--yes`, or a
confirmation in the menu.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| The API exits with "Invalid environment variables" or "Missing BETTER_AUTH_SECRET" | Compare `.env` with `.env.example`; the message names the variable. |
| Commands can't connect to the database | Check that `docker compose -f deploy/compose.dev.yml ps` shows `postgres` running, and that `DATABASE_URL` uses port 5433. |
| Pages fail after you pull new changes | Run `bun install` and `bun run ops migrate --yes`. |
| You need the link in an activation or reset email | With `EMAIL_MODE=log`, it is in the API's output. |
| You work in several worktrees | They share the containers. Give each its own database name in `DATABASE_URL` and its own `REDIS_KEY_PREFIX`. |

## Next

Read the [domain overview](domain/README.md) to understand what you see, then
[find the guide for your change](development/README.md).
