# Database operations

`bun run ops` is the one tool for operating the database. Run it from the repository root. Without
arguments it shows the migration status and a menu; `--help` lists every command. The same tool ships
in the API image as `bun cli.js`.

For how the application connects, and for changing the schema, see
[data storage](../architecture/data-storage.md).

## Which database a command uses

Commands use `POSTGRES_URL`. With `--prod` they use `POSTGRES_URL_PROD`, and never fall back to the
other. Keep `POSTGRES_URL_PROD` only in a maintainer's own untracked `.env`. It must be a direct
connection, because migrations can't run through a transaction pooler.

The safeguards look at the address actually used:

- **Any database that isn't on this machine** prints its host and asks you to type `prod`, even for
  `status`. `--yes` skips the question. Without a terminal and without `--yes`, the command refuses.
- **`reset` and the seeds are local only.** No flag changes that, and they aren't in the image. See
  [demo data](../getting-started.md#demo-data).

## Check and apply migrations

```bash
bun run ops status
bun run ops migrate
```

`status` lists pending migrations for both configured databases, and says "up to date" when there
are none.

A deployment applies pending migrations by itself: its `migrate` job runs before the API starts. If
it fails, the API stays stopped and the job's log says why. To migrate a remote database by hand
instead:

```bash
bun run ops migrate --prod
```

## Create the organisation structure

```bash
bun run ops org bootstrap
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
bun run ops admin bootstrap --email person@example.org --name "Person"
```

They get an email with an activation link. If they are already an Admin, the command offers to send
the activation or a password reset again.

Send an existing, active Admin a password reset:

```bash
bun run ops admin recover --email person@example.org
```

Make an existing User an Admin:

```bash
bun run ops grant-admin person@example.org
```

None of these reactivates a Deactivated User.

The `admin` commands send email, so they also need the application's own configuration. **From a
laptop with `--prod`, set `BETTER_AUTH_URL` to the production origin and `EMAIL_MODE=smtp` with its
settings.** The command prints both before it asks for confirmation. `POSTGRES_URL` must also be
set, although `--prod` never connects to it.

## In a deployment

Run the tool in the `api` container, from its console in Portainer or with
`docker compose exec api`. It uses the container's own database and email settings:

```bash
bun cli.js org bootstrap
bun cli.js admin bootstrap --email person@example.org --name "Person"
```

The API's database role can only read and write rows. It can't migrate or read the migration history,
so check the status through the `migrate` service:

```bash
docker compose run --rm migrate bun cli.js status --yes
```

## Browse the data

```bash
bun run ops studio
```

This opens Drizzle Studio, from a checkout only.

## Backups

The local stack's volume is not a backup. Production's database is the shared server that
[csk-infra](https://github.com/chalmers-choir/csk-infra/blob/main/docs/postgres.md) operates; see its
section on backups.
