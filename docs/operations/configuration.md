# Configuration

The API reads its configuration from environment variables. [`.env.example`](../../.env.example)
lists them with their local values, and [`env.ts`](../../apps/api/src/core/config/env.ts) validates
them at start-up. This page explains what the optional ones turn on. For how values reach staging and
production, see csk-infra's
[environment](https://github.com/chalmers-choir/csk-infra/blob/main/docs/environment.md) and
[credentials](https://github.com/chalmers-choir/csk-infra/blob/main/docs/credentials.md) guides.

On start-up the API logs which features are on. Check that list after changing a value. A malformed
value stops the API with a message that names the variable. To test that the services behind them
work, [run diagnostics](database.md#check-that-a-deployment-works).

The names follow the
[application contract](https://github.com/chalmers-choir/.github/blob/main/docs/application-contract.md#configuration).

## Public address

`APP_ORIGIN` is the origin people open in their browser. Email links point there, and the API
refuses writes from any other origin.
The shared runtime requires an explicit deployment tier, its exact HTTPS portal origin and the image’s
baked build version for deployed builds. Local development uses the loopback origin by default.
Only the disposable local Compose fixture opts into testing a production image on loopback.

See [API registration](../../apps/api/src/core/auth/oauth/README.md#api-scopes) before upgrading a Hub that issues website tokens.

## Message encryption

`MESSAGE_ENCRYPTION_KEYS` is required. It encrypts the Messages between members in the database. Create a
key with:

```bash
openssl rand -hex 32
```

**If every copy of a key is lost, the Messages it encrypted are lost too.** Back it up when you create it,
somewhere other than the database backups. Give each environment its own.

To rotate the key, put a new one first and keep the old ones after it, separated by commas:

```dotenv
MESSAGE_ENCRYPTION_KEYS=<new key>,<old key>
```

New Messages use the first key, and the others only read older ones. Existing Messages aren't encrypted
again, so rotating doesn't protect them from someone who already has the old key and the database.

[Diagnostics](database.md#check-that-a-deployment-works) and the API's own checks fail for *Messages* when a
key that Messages still need is missing. Put it back, and they can be read again.

## Email

| `EMAIL_MODE` | Effect |
| --- | --- |
| `log` (default) | Skip delivery without printing links, codes or message contents. |
| `smtp` | Set `SMTP_HOST`, `SMTP_PORT` and `SMTP_FROM`. Supply both credentials or neither. |

The [shared sender](https://github.com/chalmers-choir/csk-shared/tree/main/packages/mail) requires TLS by default. For `bun run dev`, copy the mail settings from `.env.example`, including `SMTP_TLS=plaintext` for local Mailpit on port 1025. Read messages at [Mailpit](http://127.0.0.1:8025).

## Live updates

Set `REDIS_URL` to a Redis 7+ server to enable live updates, the push notifications that follow a
Message, and showing who is online. Use `rediss://` for a remote server, and give each environment its own database and
`REDIS_KEY_PREFIX`. Without `REDIS_URL` the app works, but pages update only when they are loaded
again, nobody is shown as online, and only an Admin's broadcasts and test notifications are pushed.

Each open browser tab holds a Redis connection of its own, so size the server's connection limit for
concurrent tabs.

## Push notifications

Web push needs a VAPID key pair and a contact address. Generate the pair once:

```bash
bunx web-push generate-vapid-keys
```

```dotenv
VAPID_PUBLIC_KEY=<public key>
VAPID_PRIVATE_KEY=<private key>
CONTACT_EMAIL=webmaster@example.org
```

- Keep the private key secret. The browser gets the public key from the API, so changing the pair
  needs no new build.
- Keep the same pair for as long as existing subscriptions should work: **replacing it makes everyone
  subscribe again**.
- `CONTACT_EMAIL` is given to push providers, so use an address someone reads.

Browsers allow push only over HTTPS or on `localhost`.

## Object storage

Use the five explicit S3 settings in the [storage contract](https://github.com/chalmers-choir/.github/blob/main/docs/storage.md).
Use the environment's HTTPS endpoint and its private Hub bucket. The API refuses missing or mismatched
settings at startup. Migrations need no storage. The local stack script starts a private Garage
service, creates the `csk-hub-local` bucket and saves its generated credentials in `deploy/local.env`.
Integration and browser tests start an isolated, digest-pinned Garage container with Docker
and disposable credentials. They never use deployed storage.

Watch the storage feature check for access failures or missing sampled files.
Keep writes and cleanup stopped while taking or restoring a [paired backup](https://github.com/chalmers-choir/csk-infra/blob/main/docs/storage.md).
Restore PostgreSQL and Garage metadata and data together on an isolated network. Check published
objects against their owning features' references and SHA-256 digests before resuming. Resolve missing
objects from the matching backup. Keep the recovery window within 30 days for retired objects.
Unpublished uploads become eligible after one day. Never replay deletions from a different database snapshot.
