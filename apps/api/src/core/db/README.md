# Database

The application's database client (`index.ts`), the client factory (`client.ts`), the migration
runner (`migrate.ts`), the data-only runtime role (`runtime-role.ts`), Drizzle schemas (`schema/`)
and the TLS policy for reaching a managed database (`tls.ts`).

## The application contract

The application consumes one variable: `POSTGRES_URL`. Locally it comes from `.env` and points
at the dev Compose container; in a deployment the host provides it. Application code never
chooses between local and production and never reads `POSTGRES_URL_PROD` — that choice belongs
to the database CLI in `src/cli`.

`index.ts` is the application's client for `POSTGRES_URL`. Whatever chooses its own database —
the CLI, the development scripts and the test harness — calls `createDb(url)` from `client.ts`,
so nothing needs a subprocess or a modified environment to reach another database.
`migrateDatabase` in `migrate.ts`, drizzle-orm's migrator, is the one migration runner;
drizzle-kit is used only to generate and check migrations and for Studio.

## Verified TLS

`tls.ts` answers one question: how is a connection string dialled securely? A local database
(`localhost`, `127.0.0.1`, `[::1]`, with no `host` or `hostaddr` parameter) is dialled in plain
text. Every other connection is verified against the Supabase root CA with
`rejectUnauthorized: true`, unless its own URL says `sslmode=disable`. The Compose stack uses
that for its database on the private network (`postgres:5432`), where there is no certificate to
verify; the choice is visible wherever the URL is configured, and there is no other switch.
`sslmode=disable` doesn't make a database local: the CLI still asks for confirmation.

Any `sslmode` in the connection string is removed before connecting, because `pg` lets it
override explicit `ssl` options, which would silently discard the CA.

### The committed CA

`certs/supabase-root-2021.ts` holds Supabase's root certificate. Supabase signs its
database certificates with this root rather than a public CA, so no system trust store
contains it. It is public trust material, identical for every Supabase project, and is
committed rather than kept in `.env`.

It is a TypeScript module rather than a `.crt` file so that nothing reads the filesystem
at runtime. It travels with the import graph into the API bundles and into
drizzle-kit's bundled config, with no file-tracing configuration.

- Provenance: downloaded from the Supabase dashboard (Database settings → SSL
  Configuration).
- Subject: `CN=Supabase Root 2021 CA, O=Supabase Inc`.
- Expires: 26 April 2031. Replace it before then.

## Direct versus pooled connections

Supabase exposes a transaction pooler on port 6543 and a direct connection on port 5432.
The deployed app can use the pooled string. Migrations cannot run through
the transaction pooler, so the production URL the CLI uses (`POSTGRES_URL_PROD`) must
be the direct connection.
