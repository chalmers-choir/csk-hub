# OIDC integrations

An Admin configures the Login Client and enables its claim groups. Website and Bookie clients
request `openid profile` and read the list-valued claims in UserInfo. The Hub computes a value
for each enabled group and omits the claim when the User qualifies for no values. The shared
[catalogue](../../../../../../packages/shared/src/core/auth/oauth/catalogue.ts) defines the claim
names and OAuth scopes.

Claim settings live under `metadata.csk` on the OAuth client. Use `client-claims.ts` to read and
write them. Writes merge the Hub settings into existing metadata to preserve Better Auth's keys.

## Separate Login and Service Clients

A Login Client uses authorization code and PKCE, redirects, Login Claims and optional delegated
User scopes. A Service Client uses client credentials and explicit machine scopes, no redirects,
Login Claims or delegated grants. Register two credentials if an application uses both. A saved
client's type cannot change, and a new combined registration is refused.

### Existing combined clients

Bookie historically used its Login Client to refresh the Website. Existing combined clients
are marked as legacy and their grants continue to work until explicitly reconciled. Do not remove
the machine grant before its replacement is live:

1. Inventory combined registrations in each Hub environment. Verify the exact Website origin
   has `api:website.revalidate`; preserve all unrelated scopes.
2. Deploy and verify the website's compatible receiver first. Register a dedicated Service Client
   with only that grant. Provision Bookie's separate `API_CLIENT_ID` and `API_CLIENT_SECRET`;
   preserve the Login Client credentials.
3. Verify the new caller refreshes a synthetic concert, that the updated content is visible and
   that ordinary organizer sign-in still works. For DEV, provision `DEMO_BOOKIE_SERVICE_CLIENT`
   before deploying Hub's new seed, so a database reset creates the split identities.
4. In Hub Admin → Clients, choose **Remove machine access** on the legacy client and confirm.
   This removes the client-credentials grant and its machine scopes, keeps its existing login
   credential and settings, and cannot grant additional access. Verify a fresh machine token
   request with the old credential is denied; already issued tokens expire normally.
5. Once no combined registrations remain in any environment, remove the temporary legacy
   reconciliation UI and enforce the final strict no-combined invariant at issuance. Track the
   operational verification and final restriction in Hub #401.

Do not roll out the final strict denial during the transition. Use a service-capable rollback
path after revocation rather than restoring a combined client.

## API Scopes

In Admin → Clients, register the API's HTTPS origin and its unique machine scopes.
Assign only the scopes the caller needs. The provider reads persisted resources on issuance.
Disabling an API stops new tokens. Existing signed tokens remain usable until expiry.
To correct an API origin, edit its API resource and select Change audience. Client grants
remain in place and target the new audience. Hub stops issuing tokens for the old audience,
but previously issued tokens for it can remain valid until expiry.

Before upgrading, verify that each environment has its existing website origin in
`oauth_resource` with `api:website.revalidate` among its allowed scopes, and that the dedicated Bookie Service Client has that grant. For a fresh installation register these in Admin.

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
