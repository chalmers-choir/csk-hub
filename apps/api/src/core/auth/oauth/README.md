# OIDC integrations

An Admin configures the Login Client and enables its claim groups. Website and Bookie clients
request `openid profile` and read the list-valued claims in UserInfo. The Hub computes a value
for each enabled group and omits the claim when the User qualifies for no values. `access-rules.ts` holds
who qualifies; the same rules answer applications that ask for everyone with a role. The shared
[catalogue](../../../../../../packages/shared/src/core/auth/oauth/catalogue.ts) defines the claim
names and OAuth scopes.

Claim settings live under `metadata.csk` on the OAuth client. Use `client-claims.ts` to read and
write them. Writes merge the Hub settings into existing metadata to preserve Better Auth's keys.

## Separate Login and Service Clients

A Login Client uses authorization code and PKCE, redirects, Login Claims and optional delegated
User scopes. A Service Client uses client credentials and explicit machine scopes, no redirects,
Login Claims or delegated grants. Register two credentials if an application uses both. A saved
client's type cannot change, combined registrations are refused, and only a Service Client may
obtain a client-credentials token. A Service Client can be provisioned without any grants;
it cannot obtain a token until an Admin explicitly grants an API scope.

Deactivate a client before retiring it. Admins can permanently delete a deactivated client;
its stored grants, tokens and consents are removed, but other applications' sessions and
already issued signed tokens may remain valid until expiry.

## API Scopes

In Admin → Clients, register the API's HTTPS origin and its unique machine scopes.
Assign only the scopes the caller needs. The provider reads persisted resources on issuance.
Disabling an API stops new tokens. Existing signed tokens remain usable until expiry.
To correct an API origin, edit its API resource and select Change audience. Client grants
remain in place and target the new audience. Hub stops issuing tokens for the old audience,
but previously issued tokens for it can remain valid until expiry.

For Bookie’s Website refreshes, register the Website origin with `api:website.revalidate` and
grant it to Bookie’s separate Service Client.

Request a token using client credentials, a granted scope and the registered origin as
`resource`. Verify issuer, audience, expiry, token type, client identity and scope at the API.

## Delegating a User's access

Register a delegated scope such as `user:admin.calendar` and enable it for a sign-in client.
The prefix `user:admin.` requires a current Hub Admin. The prefix `user:member.` requires
an active User with Hub access. The receiving API must still authorize the object and action.

Request `openid user:delegate:admin.calendar` with authorization code and PKCE. After consent,
authenticate the same client at the token endpoint and send a form with these fields.

| Field | Value |
| --- | --- |
| grant_type | `urn:ietf:params:oauth:grant-type:token-exchange` |
| subject_token_type | `urn:ietf:params:oauth:token-type:access_token` |
| subject_token | The access token from that sign-in |
| resource | The registered API origin |
| scope | `user:admin.calendar` |

Hub checks the current session, client grant and User permission. The subject token can be
exchanged once. Verify the resulting access token's signature, issuer, audience, expiry and
scope. Use `sub` for the User and require `act.sub` to match the expected `client_id`.
Keep these checks separate from machine access and back-channel logout.

See [the decision on Login Claims and API Scopes](../../../../../../docs/adr/0008-login-claims-and-api-scopes.md)
for the reasoning behind the separate settings and grant rules.
