import { createRoute, z } from "@hono/zod-openapi"
import {
  apiError,
  createRouter,
  errorResponses,
  jsonBody,
  jsonResponse,
  requireMember,
  ValidationErrorSchema
} from "@/core/http"
import { readConsentRequest } from "../consent-request"

const describeConsentRequestRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/oauth/consent-request",
  operationId: "describeConsentRequest",
  summary: "What the consent screen shows for a signed OAuth authorization request.",
  description:
    "Takes the query string the provider redirected to `/oauth/consent` with. A read sent as POST so the " +
    "signed request stays out of API logs. Answer it with Better Auth's `oauth2/consent`.",
  tags: ["oauth"],
  request: jsonBody(z.object({ query: z.string().max(8192) }).openapi("ConsentRequestQuery")),
  responses: {
    200: jsonResponse(
      "The requesting client.",
      z
        .object({
          clientName: z.string(),
          redirectHost: z.string().openapi({ description: "Where the client receives the answer." }),
          scopes: z.array(z.string())
        })
        .openapi("ConsentRequest")
    ),
    400: jsonResponse(
      "`INVALID_CONSENT_REQUEST`: the signature does not verify, it expired, or the client is unknown. " +
        "`VALIDATION_FAILED`: the request failed validation.",
      z.union([
        ValidationErrorSchema,
        z.object({ code: z.enum(["INVALID_CONSENT_REQUEST"]) }).openapi("ConsentRequestError")
      ])
    ),
    401: errorResponses[401]
  }
})

/** The signed-in side of Hub OIDC sign-in. Mounted under `/api/v1`. */
export const oauthConsentRouter = createRouter().openapi(describeConsentRequestRoute, async (c) => {
  const request = await readConsentRequest(c.var.services.auth, c.req.valid("json").query, c.req.raw.headers)
  if (!request) return apiError(c, 400, "INVALID_CONSENT_REQUEST")
  return c.json(request, 200)
})
