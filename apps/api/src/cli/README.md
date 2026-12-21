# Database CLI

`bun run ops` is the single entrypoint for database operations. Run it from the repository root;
it runs in `apps/api` and loads the root `.env`. The same CLI ships in the API image as
`bun cli.js`, without the development commands. `db:generate` and `auth:generate` stay separate
because they work offline.

```bash
bun run ops                      # status, then an interactive menu
bun run ops status               # migration status of POSTGRES_URL and POSTGRES_URL_PROD
bun run ops migrate              # apply pending migrations
bun run ops studio               # Drizzle Studio
bun run ops org bootstrap        # add missing default Choirs, Sections and fixed Groups
bun run ops admin bootstrap --email <email> --name <name>   # invite an Admin
bun run ops admin recover --email <email>                   # password reset for an Admin
bun run ops grant-admin <email>  # make an existing user an Admin

# Local databases only
bun run ops reset                # erase, migrate and create the default org structure
bun run ops seed-users           # 100 verified local example accounts, including three Admins
bun run ops seed-groups          # balanced placements, example groups and their history
bun run ops seed-posts           # 24 published example Posts, after seed-users
bun run ops seed-events          # example Events and Responses, after seed-groups
bun run ops seed-demo            # org structure and all of the above, after migrating

bun run ops migrate --prod       # asks you to type "prod" first
bun run ops migrate --prod --yes # unattended
```

## Targets

Commands use `POSTGRES_URL`. `--prod` uses `POSTGRES_URL_PROD` instead, and never falls back.
`POSTGRES_URL_PROD` belongs only in a maintainer's own untracked `.env`. It must be the direct
Supabase connection on port 5432, not the transaction pooler.

Commands run in-process on a client for the selected URL. Studio is the exception: drizzle-kit is
its own program, and gets the selected URL as `POSTGRES_URL`.

## Guardrails

The guards look at the connection string actually used, not at flags.

- **Any database that is not on this machine** — chosen with `--prod`, or a container's own
  `POSTGRES_URL` — prints a banner naming its host and asks you to type `prod`, for every
  command including `status`. `--yes` skips the question. Without a terminal and without
  `--yes`, the command refuses. `status` still shows the databases it didn't need to ask about.
- **`reset` and every seed are local-only.** They refuse `--prod` and any `POSTGRES_URL` that is
  not local, including when a seed script is run by hand. `--yes` doesn't change that. They live
  in `scripts/dev` and are not in the image.
- `reset` asks before erasing a local database; `--yes` skips the question, and without a
  terminal it refuses.

## Creating the org structure

`org bootstrap` creates the Choirs MK, DK and KK with their Sections, the continuing Groups and
the annual Groups of the current and following Organisational year, in one transaction. Rerun it to
add missing defaults. It preserves existing records, including archived Groups and earlier years.
Continuing Groups match by type and annual Groups by type and year.

Choirs match by exact name. Renaming MK to Manskören means the next run adds a separate MK.
An archived MK still counts as present. For active default Choirs, only missing Sections in a
subset of the standard Voice layout are added. Custom layouts are left alone.

## Admin accounts

- `admin bootstrap` creates the named Admin through Better Auth with no password and sends an
  activation invitation. Another Admin existing is no reason to refuse. If the account is already
  an Admin, it offers to resend the activation (not yet activated) or a password-reset email.
  `--yes` also answers that question.
- `admin recover` sends a password-reset email to an existing, active Admin.
- Neither promotes or reactivates an account. `grant-admin` promotes an existing user, keeping
  their other roles; a deactivated user stays deactivated.

The Admin commands read the application's configuration: `BETTER_AUTH_URL`, which the email links
point to, `BETTER_AUTH_SECRET`, the email settings and the VAPID keys. **With `--prod` from a
laptop, set `BETTER_AUTH_URL` to the production origin and `EMAIL_MODE=smtp` with its settings.**
The command prints both before asking for confirmation. `POSTGRES_URL` must be set too, although
`--prod` never dials it.

## Production migrations

Migration SQL lives in `apps/api/drizzle/`. The CLI, release image and test databases use
drizzle-orm's migrator. Drizzle Kit handles migration generation, checks and Studio.

Nothing checks migrations during a build. On Vercel, run `bun run ops migrate --prod` before
releasing a commit that needs a new schema. In the Compose stack, the `migrate` job runs on
every start (see [`deploy/README.md`](../../../../deploy/README.md)).

TLS verification follows the shared policy in `src/core/db/tls.ts`; see
`src/core/db/README.md`.

## Local demo data

After `bun run ops migrate`, run `bun run ops seed-demo`. It adds missing defaults with
`org bootstrap`, then seeds people,
placements, Posts and Events, all in one transaction. It never resets the database. To run the
individual seeds, do `org bootstrap`, `seed-users`, `seed-groups`, `seed-posts`, then
`seed-events`.

On an empty database the demo contains:

- 100 distinct named, email-verified Users, with usernames `singer001` through `singer100`.
  Sign in as `singer-001@example.com` through `singer-100@example.com`, all with password
  `password`; the first three Users are Admins. New accounts share one salted credential hash per seed run.
- 34/33/33 singers across DK, KK and MK, with 8–9 singers per Section. KK alternates
  divisions within its S/A/T/B Sections. Existing unplaced active Users are placed too;
  the seed balances around existing placements rather than moving anyone.
- Varied Choir join dates from 2021–2025, Section and division changes, independent
  self-reported Voice capabilities, and some Users who have declared none.
- Fixed annual Groups for the current and following Organisational year, the continuing
  Föräldramötet and Utantillkommittén, an example gig group, and a project group. Formal Positions
  are code-controlled definitions; the basic seed leaves appointments for Admins to assign.
- 24 fictional Swedish Posts with paragraphs, headings, lists, emphasis and blockquotes,
  published by the example Admins between August 2025 and October 2026. They use the editor's
  document format and appear in the shared News feed. Their event details are demo content.
- Example Events from the coming Monday on. Each Choir has a weekly rehearsal series on its own
  weekday, a sectional (KKB, MKT1, DKS1), a Draft julkonsert and a Cancelled extra rehearsal.
  For all of CSK: the Alumnikväll gig with its gig group and Event details, the Höstsittning,
  the Januarimöte Körmöte for everyone and a room Booking, at the Locations Scania and Kårhuset.

Stable identities make these seeds repeatable: they insert missing fixtures and keep existing
passwords, profile edits and Post edits. Direct scripts also enforce the local-only
database guard. To return to the original demo after editing it, deliberately run
`bun run ops reset`, then `bun run ops seed-demo`.

## Drizzle v1 migration history

Both Drizzle packages are pinned to `1.0.0-rc.5`. Each migration now has a timestamped
folder containing `migration.sql` and a v9 `snapshot.json`; there is no shared journal.
The 18 SQL files were preserved byte for byte during conversion, including the
hand-written domains, triggers and `NULLS NOT DISTINCT` index.

Better Auth uses its `relations-v2` adapter and the matching `auth` CLI. Running
`bun run auth:generate` emits `defineRelationsPart` definitions for Drizzle v1.

The conversion repaired three metadata issues:

- The data-only `member-role-to-user` migration had no snapshot. Its snapshot repeats
  the preceding schema with its own ID, and the following snapshot points to it.
- `post-body-to-document` and `post-body-search` originally shared a second. Their
  folder timestamps were moved to the next two seconds to retain dependency order.
  Both moved out of the original second so v1 backfills their ledger names by SQL
  hash, rather than assigning both rows to the same timestamp match.
- Check and partial-index expressions were normalized by removing their own table
  qualifier before conversion. This avoids the converter's [false schema changes](https://github.com/drizzle-team/drizzle-orm/issues/6020)
  and an index rebuild that would lose the hand-written `NULLS NOT DISTINCT` behavior.

`bunx drizzle-kit check` and `bun run db:generate` should report no schema changes.
Keep the converted folders and the upgraded packages together when deploying.

The first v1 `bun run ops migrate` upgrades the database ledger, adding `name` and
`applied_at` and backfilling existing migration names. The status command
can read both ledger versions without writing to either: v1 uses folder
names, while a legacy ledger is matched by SQL hash. Test the ledger upgrade on a
local copy before using the normal guarded production migration command.

## Organisation model cutover

The `20261116194645_redesign-organisation-appointments` migration requires an **empty
`group` table**. Its first statement refuses any retained Group, including archived Groups,
before changing enum values, dropping legacy tables or recording the migration as applied.
An ordinary `bun run ops migrate --prod` against existing reference Groups therefore stops
with an explicit cutover error; it does not prepare or reset the database for you.

The migration drops the old Membership, Position catalogue and holding tables without
converting their records. It does not preserve existing Group or Section identities. The
legacy enum values must still be renamed even on an empty organisation because earlier
migrations created the old PostgreSQL enum definition. Reference setup then creates fresh
Choirs, Sections, continuing Groups and annual Groups with valid organisational years (`org bootstrap`).

For an intentionally disposable local database, run `bun run ops reset`, then
`bun run ops seed-demo`. Reset erases the whole local database, including Users, Posts and
Events; use it only when all of that data is disposable. Reset refuses production and
non-local database targets. Seed commands do not reset or clear existing Groups.

For a database with data to retain, prepare a separate, reviewed cutover before applying
this migration:

1. Stop application writes, take a backup and verify that it can be restored. Rehearse the
   cutover on a local copy.
2. Inventory the Groups, Sections, Choir relationships and legacy participation, plus references
   from other data such as Event organisers and Targets. Decide explicitly which data is
   discarded and which references must be retained or remapped to newly seeded Groups.
3. Prepare the empty Group table through that reviewed data plan. Do not use a blanket
   `CASCADE`, delete unrelated records or erase the migration ledger to bypass the guard.
   Users, Posts and Post reads need not be removed; an empty Group table is the prerequisite,
   not an empty database. This PR supplies no automatic production cleanup or reference remapping.
4. Verify that the Group table is empty, apply `bun run ops migrate --prod`, then run
   `bun run ops org bootstrap --prod`. Both commands retain their production confirmation.
   Restore planned participation and remap retained references explicitly; local demo seeding
   is unavailable in production. Check Group labels, rosters and affected Events before
   resuming writes.

If retained Group identities or participation require an in-place upgrade, implement and test
that migration separately instead of disabling this guard.

This migration replaces the earlier unmerged PR migrations. Databases that applied an earlier
version, including a pre-guard version of this same migration, will not rerun it automatically.
They require a deliberate local reset/reseed or a separately planned upgrade. Do not edit their
migration ledger to force a replay.

## Section identities

Section names are derived from the current Choir name and the Section Voice; they are never
stored as editable names. A Choir rename therefore changes Section labels without replacing
their identities or participation.
