# Data storage

PostgreSQL holds everything Hub knows. The tables are defined as Drizzle schemas in
[`core/db/schema`](../../apps/api/src/core/db/schema), one file per owner, and the migrations are in
[`apps/api/drizzle`](../../apps/api/drizzle). To run migrations or seeds, see
[database operations](../operations/database.md). For transactions and locks, see
[database access](../development/code-style.md#database-access).

## Changing the schema

1. Edit the Drizzle schema. For an enum that both apps use, put its values in
   `packages/shared/src/shared/enum-values.ts` and use that list.
2. Generate a [named](../development/code-style.md#database-migrations) migration, and read the SQL:

   ```bash
   bun run db:generate --name=add-group-memberships
   ```

3. Apply it and run the tests:

   ```bash
   bun run ops migrate --yes
   ```

4. Commit the migration's whole folder. Never edit a migration that has been merged.

The schema for sign-in, `schema/auth.ts`, is generated from the Better Auth configuration. After
changing that configuration, run `bun run auth:generate` before step 2.

### Last sign-in

Hub records each User's last successful sign-in in `user_sign_in`, because Better Auth's sessions can't
tell: signing out removes them, and turning on two-factor sign-in adds one. Renewing a session, impersonation
and signing in to another application with an existing session don't count. Only Admins can read it.

| Row | Meaning |
| --- | --- |
| With a time | Their last sign-in |
| Without a time | Unknown: they could sign in before Hub began recording, and haven't since |
| None | Never signed in |

A failed write is logged as `auth.sign_in_record_failed` and doesn't stop the sign-in, so the table then misses
that one.

### Organisation rules as rows

`group_type_policy`, `position` and `position_grant` hold the part of the organisation
[catalogue](../../packages/shared/src/core/org-structure/catalogue.ts) that the database needs. Triggers,
foreign keys, the Board exclusion and the query for granted Memberships read them. The catalogue is the
source: **change it and its rows together**, with an `INSERT`, `UPDATE` or `DELETE` in a named migration
(`bun run db:generate --custom --name=...`). A test fails when they differ. Nothing else writes these tables.

#### Changing a rule from a given year

`position` and `position_grant` have a `first_year` and a `last_year`: Organisational years, named by their first
July and both included, where null means no limit. Don't edit or delete a rule that earlier years followed. End it,
and add the new one beside it. As an invented example, if the
Vice ordförande were in Sexmästeriet instead of Rekryteringskommittén from 30/31, the catalogue would say:

```ts
grants: [
  { groupType: GroupType.Board },
  { groupType: GroupType.RecruitmentCommittee, lastYear: 2029 },
  { groupType: GroupType.SocialCommittee, firstYear: 2030 }
]
```

and the migration:

```sql
UPDATE position_grant SET last_year = 2029
  WHERE position_code = 'vice-ordforande' AND group_type = 'recruitment-committee';
INSERT INTO position_grant (position_code, group_type, first_year)
  VALUES ('vice-ordforande', 'social-committee', 2030);
```

- Make the change before the new year begins. Someone already appointed for it gets the new rule at once, and a Helper
  period they have in a Group that the Position now brings must be ended in the same migration.
- To end a Position, set its own `lastYear`. Existing appointments aren't checked again, so the same migration must
  end those that run past the last year and delete those that begin after it.
- Only the Position and its grants have years. Where a Position is held, whether it follows the year and the rules for
  Group types apply to every year.

### Rules that only the SQL knows

Some rules are hand-written in the migrations because Drizzle can't express them: triggers, policy
functions, range exclusions, the Voice domains and one `NULLS NOT DISTINCT` index. **Drizzle's
snapshots don't include them, so a generated migration can silently drop or miss one.** A comment in
the schema names the migration that holds each rule. When you change the organisation catalogue or an
Event rule, check whether SQL repeats it:

- Organisation: Group shapes, appointment contexts, one Board office per person
  ([migration](../../apps/api/drizzle/20270101024101_add-organisation-rule-tables/migration.sql)).
  They don't run when Erasure clears the person
  ([migration](../../apps/api/drizzle/20270101023033_keep-participation-after-erasure/migration.sql)).
  A tenure also lies within its Position's years, and a grant's years don't overlap
  ([migration](../../apps/api/drizzle/20270101033037_add-rule-years/migration.sql)).
- Choirs and other Memberships: no overlapping placements in a Choir, Voices that fit their Section and lie
  within their placement, and which Groups take direct Memberships, with which Voice
  ([migration](../../apps/api/drizzle/20270101034957_split-choir-placements/migration.sql)).
- Association membership: a User has one status at a time
  ([migration](../../apps/api/drizzle/20270101023031_add-association-membership/migration.sql)).
- Change log: entries can't be changed or deleted, except through the foreign keys at Erasure
  ([migration](../../apps/api/drizzle/20270101033940_add-change-log/migration.sql)).
- Events: participation changes, Responses and Erasure
  ([migration](../../apps/api/drizzle/20261008134757_events/migration.sql)), and which Registrations an Event
  accepts and their Erasure ([migration](../../apps/api/drizzle/20270101010219_event-registration-capacity/migration.sql)).

PostgreSQL has no `=` for a domain over an enum. A query that filters on `voice_capability.voice`
must cast it (`${voiceCapability.voice}::voice = 'B1'`), or it fails with "operator does not exist".

## Connections

The application knows one variable, `DATABASE_URL`, and never chooses between local and production.
`core/db/index.ts` is the client for it. Anything that picks its own database, such as the CLI, the
development scripts and the tests, calls `createDb(url)` from `client.ts`.

One runner, `migrateDatabase` in `migrate.ts`, applies migrations everywhere: in the CLI, in the
release image and in test databases. Drizzle Kit only generates and checks migrations and serves
Studio.

In a deployment the API connects with a role that can only read and write rows. Migrations run as the
schema's owner, in a separate job.

### TLS

`tls.ts` decides how every connection is made:

| Address | Connection |
| --- | --- |
| `localhost`, `127.0.0.1` or `[::1]` | Plain text |
| Has `sslmode=disable` | Plain text. The Compose stacks use this on their private network. |
| Anything else | TLS, verified against Supabase's root certificate |

Any other `sslmode` in the address is ignored, because `pg` would let it override the certificate
check. `sslmode=disable` doesn't make a database local, so `bun run ops` still refuses it.

The certificate is committed as `certs/supabase-root-2021.ts`. It is public, and a TypeScript module
so that it is bundled with the code. **It expires on 26 April 2031.** A database that uses another
certificate authority needs a change here.

Migrations need a direct connection, not a transaction pooler (Supabase's port 5432, not 6543).

## Object storage

Hub uses the shared storage package's managed files in its private Garage bucket. PostgreSQL's
`storage_file` table owns verification, retirement and retry state. Each feature owns its file
references and access rules, using a foreign key to a live file.

A committed intent precedes every PUT. Shared storage verifies the private object before a
feature attaches it and retires any previous file in a transaction. The foreign key prevents
retirement of a referenced file. Cleanup runs once in the background when the API starts.
Operators can also run it from the maintenance console to remove files after the retention window.

### Profile pictures

The User's standard Better Auth `image` field stores the absolute, versioned URL for their current
managed file. Active Hub accounts can read it, and impersonated sessions cannot change it.
An application with a service token carrying `api:csk-hub.members.avatar.read` on the Hub API
resource can fetch the current WebP at `GET /api/v1/members/{memberId}/avatar` without a browser
session. Register the scope on the existing Hub resource and grant it only to approved service
clients; no grants are created automatically. Both paths refuse disabled members and missing files.
OIDC clients requesting the user's profile receive the standard picture URL; the URL itself does
not authorize access to the file.

Browsers keep a picture for a minute and then ask whether it is still current, which doesn't read the
file again. A new picture has a new URL, so it shows at once. `?size=small` returns a smaller image for lists
and bylines.

Hub locks the User, changes the URL and retires the previous file in one database transaction.
Unlike a typed foreign key, the URL reference is enforced by Hub's write and read checks. Erasure
clears it and schedules the managed file's removal. The editor sends a lossless 512-pixel PNG crop and Hub normalizes
images to a 512-pixel square WebP without source metadata.

### Inline photos

Posts and Events share a photo node whose only storage reference is a managed file UUID. A
`content_photo` row owns the foreign key to that live file and identifies either a pending
uploader or exactly one Post or Event. Photos are not shared across unrelated content.
Uploads accept bounded JPEG, PNG and WebP files, normalize orientation and resize to fit within
2048 × 2048 pixels as WebP without original metadata.

The uploader alone can view an unattached photo for 24 hours. Saving a document claims the
uploader's photos and retires removed photos in the same transaction as the content change.
Reading an attached photo requires current permission to read or edit its parent, and the
document still has to reference it. Browsers keep a photo for a minute and then ask whether they may
still show it, so a removed photo can stay visible that long. News cards load a smaller version,
which the API makes when asked. Discarding a draft or deleting an Event retires its photos.
The existing startup and maintenance cleanup retire expired pending uploads before deleting
files whose retention period has elapsed. No separate worker is needed.
