---
status: proposed
---

# Better Auth stays outside the API contract

Better Auth owns its endpoints, including OIDC, and the API exposes its handler unchanged.
The generated OpenAPI contract and SDK describe Hub-owned operations. Better Auth's own client
and reference follow the endpoints and plugin types it ships. Mirroring those endpoints would
create a second contract that could drift, and proxying their behavior could weaken origin and
cookie checks.

See the [HTTP API guide](../development/http-api.md#authentication-endpoints).
