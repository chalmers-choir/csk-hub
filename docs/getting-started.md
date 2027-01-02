# Getting started

This takes you from a clone to a running Hub with demo data that you can sign in to.

## Prerequisites

[Bun](https://bun.sh/) and Docker with Compose. Ports 3000, 3101, 5433 and 6379 must be
free.

## Run the application

1. Install the dependencies:

   ```bash
   bun install
   ```

2. Create your environment file. Local email goes to [Mailpit](http://127.0.0.1:8025). Set the two S3 credentials for a local Garage bucket named `csk-hub-local` before starting the API. For a disposable instance, run `bun tools/test-storage.ts bun run dev` in step 3. Its files disappear when you stop the command.

   ```bash
   cp .env.example .env
   ```

3. Start everything:

   ```bash
   bun run dev
   ```

   This starts PostgreSQL and Redis, applies migrations, fills a database without Users with
   [demo data](#demo-data), and starts the API and the web app.

4. Open <http://localhost:3000> and pick someone under **Lokal utveckling** on the sign-in page. **Admin**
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
  Post, a Recalled Group Post, a CSK pin and choir-specific pins. A notice for basses is visible to all current members.
- **Events:** four weeks back, with answers and Attendance, and about nine weeks ahead. The demo accounts
  haven't answered the coming ones. _Alumnikväll_ targets Arvika but is visible to current CSK members.
- **Registrations:** parties and weekends with questions and answers. Sign in as `sexmasteriet@example.com`
  to manage those with limited places:
  - _Åttiotalssittning_ is full. `webmasteriet` has a place and `medlem` waits third in line.
  - _Ost- och vinprovning_ has closed, and a late withdrawal left a place to promote someone to.
  - _Spelkväll_ has places left and no deadline.
  - _Kubbturnering_ is Cancelled and keeps its roster.
  - _Bastukalas_ starts from what you last wrote about food: sign up as `medlem`.
- **Messages:** Direct and Group Conversations with unread positions, replies, emoji reactions and a read-receipt opt-out (`sexmasteriet`). _Turné – reseplanering_ has 57 messages for testing older-message pagination.
- **References:** member mentions and links to related Posts and Events, in all three content areas. The conversation between `konsertmastare` and `medlem` mentions a nonparticipant and links to a restricted committee Post; _Luciatåg – repertoar_ links to a section rehearsal. The reader's permissions determine what resolves.
- **Admin:** historical fictional association and appointment audit entries. Shared dev also has managed illustrated profile pictures for a few fictional members; the others have initials.

Recent events expose the attendance workflow; historical
attendance remains accessible from their event pages.

All accounts have the password `password`:

| Account | Can also use |
| --- | --- |
| `admin@example.com` | everything, as an Admin |
| `webmasteriet@example.com` | the website's administration |
| `konsertmastare@example.com` | Bookie, as First Concert Master |
| `sexmasteriet@example.com` | Klokkylen |
| `medlem@example.com` | nothing more than Hub |
| `singer-001@example.com` to `singer-100@example.com` | the first three are Admins. The Ordförande, Vice ordförande, Sekreterare and CSK's Gigmästare are 011 to 014, and 015 is a Dirigent, as are 016 and 017 |

`bun run dev` seeds only a database without Users, so what you change or delete stays that way.

[Shared dev](operations/deployment.md#demo-data-on-shared-dev) has the same data, but only the five named
accounts above and these existing fictional people can sign in with the shared DEV password:

| Account | Role to try |
| --- | --- |
| `singer-015@example.com` | Dirigent |
| `singer-018@example.com` | Stämförälder |
| `singer-014@example.com` | Gigmästare |
| `singer-021@example.com` | Passive member |
| `love@example.com` | Former member |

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
| Pages fail after you pull new changes | Run `bun install` and restart `bun run dev`, which applies migrations. |
| You need the link in an activation or reset email | Open [Mailpit](http://127.0.0.1:8025). For an older .env, copy the mail settings from .env.example. |
| You work in several worktrees | They share the containers. Give each its own database name in `DATABASE_URL` and its own `REDIS_KEY_PREFIX`. |

## Next

Read the [domain overview](domain/README.md) to understand what you see, then
[find the guide for your change](development/README.md).
