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
