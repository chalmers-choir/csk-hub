import { afterAll, expect, test } from "bun:test"
import { describeConsentRequest } from "@csk-hub/api-client"
import { createApiHarness, testOrigin } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { withReleasedClaims } from "@/core/auth/oauth/client-claims"

const database = await createTestDatabase()
afterAll(() => database?.drop())

describeWithDatabase("The OIDC consent request over HTTP", database, (t) => {
  const hub = createApiHarness(t)
  const redirectUri = "http://localhost:8787/callback"

  /** Registers a client and follows its authorization request to the consent page's query. */
  async function consentQuery(cookie: string) {
    const owner = await hub.signedIn({ role: "admin" })
    const client = await hub.auth.api.adminCreateOAuthClient({
      headers: new Headers({ cookie: owner.cookie, origin: testOrigin }),
      body: {
        client_name: "Choir website",
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: "client_secret_basic",
        grant_types: ["authorization_code"],
        response_types: ["code"],
        scope: "openid profile email",
        metadata: withReleasedClaims({}, [])
      }
    })
    const authorize = await hub.request(
      `/api/auth/oauth2/authorize?${new URLSearchParams({
        client_id: client.client_id,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid profile",
        state: "state",
        code_challenge: Buffer.from(new Bun.CryptoHasher("sha256").update("v".repeat(64)).digest()).toString(
          "base64url"
        ),
        code_challenge_method: "S256"
      })}`,
      { cookie, headers: { accept: "text/html" } }
    )
    return new URL(authorize.headers.get("location") ?? "", testOrigin).search.slice(1)
  }

  test("names the client, where it receives the answer and the scopes it asks for", async () => {
    const { cookie } = await hub.signedIn()
    const query = await consentQuery(cookie)

    const { data, response } = await describeConsentRequest({ client: hub.client(cookie), body: { query } })

    expect(response?.status).toBe(200)
    expect(data).toEqual({ clientName: "Choir website", redirectHost: "localhost:8787", scopes: ["openid", "profile"] })
  })

  test("refuses a request whose signed parameters were changed", async () => {
    const { cookie } = await hub.signedIn()
    const query = new URLSearchParams(await consentQuery(cookie))
    query.set("scope", "openid profile email")

    const { response, error } = await describeConsentRequest({
      client: hub.client(cookie),
      body: { query: query.toString() }
    })

    expect(response?.status).toBe(400)
    expect(error).toEqual({ code: "INVALID_CONSENT_REQUEST" })
  })

  test("needs a signed-in User", async () => {
    const { response } = await describeConsentRequest({ client: hub.client(), body: { query: "sig=x" } })

    expect(response?.status).toBe(401)
  })
})
