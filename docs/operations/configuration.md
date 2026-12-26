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

`CHOIR_WEBSITE_URL` is the choir website's origin. Without it, clients can't get
[tokens for the website](../../apps/api/src/core/auth/oauth/README.md#api-scopes).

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
| `log` (default) | The text of each email is written to the API's log. Use it for development and test deployments. |
| `smtp` | Emails are sent. `SMTP_FROM` is then required, and in production also `SMTP_USERNAME` and `SMTP_PASSWORD`. Elsewhere, leave out both to send to an inbox without sign-in, such as [Mailpit](https://mailpit.axllent.org/). `SMTP_HOST` and `SMTP_PORT` default to Gmail. |

## Live updates

Set `REDIS_URL` to a Redis 7+ server to enable live updates and the push notifications that follow a
Message. Use `rediss://` for a remote server, and give each environment its own database and
`REDIS_KEY_PREFIX`. Without `REDIS_URL` the app works, but pages update only when they are loaded
again, and only an Admin's broadcasts and test notifications are pushed.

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

### OIDC back-channel logout

`OIDC_BACKCHANNEL_LOGOUT_ORIGINS` is an optional comma-separated allowlist of bare HTTPS
origins for eligible relying parties in the same environment (no paths, ports or credentials).
It defaults to empty. Configure it before registering a Logout URI for a Login Client, and
register only receivers that have been deployed and tested. See the
[OIDC integration guide](../../apps/api/src/core/auth/oauth/README.md#back-channel-logout).
