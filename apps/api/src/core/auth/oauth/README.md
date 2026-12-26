# OIDC integrations

An Admin configures the Login Client and enables its claim groups. Website and Bookie clients
request `openid profile` and read the list-valued claims in UserInfo. The Hub computes a value
for each enabled group and omits the claim when the User qualifies for no values. The shared
[catalogue](../../../../../../packages/shared/src/core/auth/oauth/catalogue.ts) defines the claim
names and OAuth scopes.

Claim settings live under `metadata.csk` on the OAuth client. Use `client-claims.ts` to read and
write them. Writes merge the Hub settings into existing metadata to preserve Better Auth's keys.

## API Scopes

Client configuration is Admin-only. An Admin grants `api:` scopes to a client on the OIDC clients
page.

| Scope | Lets the client | Audience |
| --- | --- | --- |
| `api:website.revalidate` | Tell the choir website to refresh its Concerts. Bookie's client needs it. | The origin of `CHOIR_WEBSITE_URL` |

The client requests a token with the `client_credentials` grant, the `scope`, and the audience as
`resource`. The token is a JWT that the receiving app verifies against Hub's keys. `provider.ts`
registers each audience with the scopes it allows, so a client without the scope can't get a token
for it. Without `CHOIR_WEBSITE_URL`, Hub rejects the request with `invalid_target`.

There are no `user:` scopes yet, and no Hub route accepts these access tokens. Tests inject
catalogue entries to exercise the remaining grant rules. When adding Delegated Access routes, use a shared
authorization helper that checks the required scope and derives the acting User exclusively from
the verified token's `sub`. Authorize caller-supplied resource identifiers independently.

See [the decision on Login Claims and API Scopes](../../../../../../docs/adr/0008-login-claims-and-api-scopes.md)
for the reasoning behind the separate settings and grant rules.

## Back-channel logout

Set `OIDC_BACKCHANNEL_LOGOUT_ORIGINS` to a comma-separated list of approved, bare HTTPS origins
for this environment's relying parties. It defaults to an empty list. An Admin can register an
exact logout endpoint on each Login Client after its receiver is deployed. The endpoint must
share an approved HTTPS origin with one of the client's registered redirect URIs. Hub refuses
startup if persisted registrations violate the deployment allowlist. Do not register Ops (its
stateless sessions cannot be revoked by this mechanism). The intended paths on the registered
application origins are:

- Bookie: `/api/staff/hub/backchannel-logout`
- Utantill: `/api/auth/backchannel-logout`
- Website: `/api/admin/oidc/backchannel-logout/`
- Klokkylen: verify its exact receiver path before registration.

The provider includes `sid` in OIDC ID tokens for opted-in Login Clients. Hub records recent
openid login bindings independently of OAuth token retention. Session deletion queues a
session-specific logout; account disabling, erasure, role/membership/appointment and relevant
client-claim changes queue logout for the affected user's recently connected Login Clients
without ending otherwise-valid Hub sessions. Calendar-driven claim changes are reconciled
every minute. Bindings are retained for 24 hours, longer than the 12-hour relying-party session
maximum; clients must establish new sessions once the receiver and registrations are enabled.

The database migration adds triggers and a transactional outbox. The native provider's
best-effort session logout is complemented by durable delivery with the existing JWKS signing
keys. The outbox retries with the same event time and JTI, does not follow redirects, and marks
undeliverable events failed before the relying party's ten-minute token-age window. Monitor
`oauth.logout.delivery-failed`, `oauth.logout.delivery-expired` and
`oauth.logout.registration-unavailable`; investigate affected applications rather than
issuing a fresh logout timestamp, which could revoke a later session. Failed records are
retained for 24 hours. Do not enable longer or claim-only privileged sessions until an actual
cross-application sign-in and logout test verifies the receiver.
