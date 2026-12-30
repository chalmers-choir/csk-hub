# Database operations

Hub has one maintenance console. In a checkout, run `bun run ops`. In a deployment, run `bun cli.ts` in
the container's console in Portainer. Without arguments it opens a menu, and `--help` lists every
command. `--simple` gives a numbered menu for consoles that can't redraw lines.

For how the application connects, and for changing the schema, see
[data storage](../architecture/data-storage.md).

## Which database a command uses

Every command uses the `DATABASE_URL` of the place it runs in. There is no way to choose another:

- **A checkout only works on a local database.** `bun run ops` refuses any other `DATABASE_URL`, and no
  flag changes that. Don't tunnel a deployed database to your machine, because it then looks local.
- **A deployment is maintained from its own container**, with that container's database and email
  settings. The first line names the database and the environment. Read it before you confirm a change.

A command that changes something needs `--yes`, or a confirmation in the menu, in both places. `reset`, the seed
commands and Drizzle Studio aren't in the image. See [demo data](../getting-started.md#demo-data), also for
[shared dev](deployment.md#demo-data-on-shared-dev).

## In a deployment

Open the console of the `api` container in Portainer, or use `docker compose exec api`:

```bash
bun cli.ts diagnostics
bun cli.ts org bootstrap --yes
bun cli.ts admin bootstrap "Person <person@example.org>" --yes
```

The console recognises production, staging and localhost by `APP_ORIGIN`, and blocks changes anywhere
else, such as on shared dev. If the target is right, add `--allow-unknown-target` before `--yes`.

The API's database role can only read and write rows. It can't migrate or read the migration history,
so `status` and `migrate` are offered only in the `migrate` job.

### Check that a deployment works

`diagnostics` connects to the database, Redis and the email server with the container's own settings,
and checks that the push keys belong together and that no Message needs a missing key. It sends nothing, shows no secrets, and exits with 1 if
something that is turned on doesn't work.

CSK Ops reads feature checks on demand and inspects aggregate managed-file counts or requests a
bounded bucket inventory. The read routes require a Hub-issued service token for this deployment's
exact `APP_ORIGIN` and `api:csk-hub.diagnostics.read`. Register that resource and grant the scope
to the dedicated Ops service client in the target Hub's **Admin → Clients**. The endpoints never
authenticate with browser cookies or return file contents or names. A read token cannot run maintenance commands.
Feature checks include the public origin and use the [shared check policies](https://github.com/chalmers-choir/csk-shared/tree/main/packages/maintenance),
including a cooldown after failed SMTP verification. Ops receives each result's original observation time
and reuse duration. A failed check does not change `/api/health`, so it cannot stop a deployment.
Hub does not schedule feature checks itself.

## Clean up retired files

The API attempts cleanup once in the background at startup. To retry or clean files that became
due since startup, run the following from the API container's console in Portainer:

```bash
bun cli.ts storage cleanup --yes
```

The command only removes due files and reports successful and failed deletions. In a checkout,
use `bun run ops storage cleanup --yes` against a private local Garage bucket.

Ops can discover this command with the existing diagnostics scope. Running it in Ops
requires a separate grant of `api:csk-hub.maintenance.storage-cleanup.run` on the
exact deployed Hub API resource, with explicit operator confirmation in Ops. Hub checks
the actual service identity and the requested version, records the service and separately
asserted GitHub operator in its audit log, and returns only counts. A timed-out operation
has an uncertain outcome; do not automatically retry it. The CLI remains available for
emergencies.

## Check and apply migrations

```bash
bun run ops status
bun run ops migrate --yes
```

`status` lists the pending migrations, or says "up to date".

A deployment applies pending migrations by itself: its `migrate` job runs before the API starts. If
it fails, the API stays stopped and the job's log says why. The job stops when it is done, so in
Portainer read its log and exit code. On the server you can also ask for the status:

```bash
docker compose run --rm migrate bun cli.ts status
```

## Create the organisation structure

```bash
bun run ops org bootstrap --yes
```

This creates the Choirs MK, DK and KK with their Sections, the continuing Groups, and the annual
Groups of this Organisational year and the next, in one transaction. Rerun it to add what is missing;
it never changes existing records.

It finds Choirs by exact name, so **if MK has been renamed to Manskören, it adds a second MK**. An
archived MK counts as present. It adds missing Sections only to a default Choir whose existing
Sections follow the standard layout.

## Admin accounts

Invite an Admin, for example the first one in a new database:

```bash
bun run ops admin bootstrap "Person <person@example.org>" --yes
```

They get an email with an activation link. If they are already an Admin, they get the activation email
again, or a password reset if they have activated their account.

Send an existing, active Admin a password reset:

```bash
bun run ops admin recover person@example.org --yes
```

Make an existing User an Admin:

```bash
bun run ops grant-admin person@example.org --yes
```

None of these reactivates a Deactivated User or resets two-factor sign-in. Another Admin resets it from the
member list. If the only Admin has lost both their app and their recovery codes, invite a second Admin with
`admin bootstrap` to do it.

The `admin` commands send email with the application's own settings, and print the destination origin and whether delivery is enabled. With `EMAIL_MODE=log` no message is sent or printed.

## Browse the data

```bash
bun run ops studio
```

This opens Drizzle Studio, from a checkout only.

## Backups

The local stack's volume is not a backup. Production's database is the shared server that
[csk-infra](https://github.com/chalmers-choir/csk-infra/blob/main/docs/postgres.md) operates; see its
section on backups.
