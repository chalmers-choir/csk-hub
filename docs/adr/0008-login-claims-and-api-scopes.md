---
status: accepted
---

# Login claims and API scopes are separate concepts

Login Clients receive Login Claims in UserInfo. The Hub computes one list-valued claim per
enabled claim group, keeping eligibility rules in the Hub. API Scopes are configured and enforced
separately because they grant an access token permission to call Hub APIs.

Delegated Access (`user:`) comes from the authorization code grant and applies the signed-in
User's restrictions. Machine Access (`api:`) comes from the client credentials grant and has no
User restrictions, so an Admin must grant it explicitly.

For Delegated Access (`user:`), derive the acting User exclusively from the verified access
token's `sub` claim. Never use a caller-supplied User ID as the acting User. Authorize any
additional resource identifiers independently.

See the [OIDC integration guide](../../apps/api/src/core/auth/oauth/README.md).
