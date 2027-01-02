import type { ApplicationId } from "@chalmers-choir/runtime"
import type { ClaimGroupId } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { createRoute, z } from "@hono/zod-openapi"
import { listAccessHolders } from "@/core/auth/oauth/access-rules"
import {
  createRouter,
  errorResponses,
  jsonResponse,
  requireService,
  serviceErrorResponses,
  serviceSecurity
} from "@/core/http"

export const accessReadScope = "api:csk-hub.access.read"

/** The applications whose roles Hub decides, and the claim group that releases them at sign-in. */
const claimGroupOf = {
  "chalmers-sangkor": "website-access",
  "csk-bookie": "bookie-access",
  klokkylen: "klokkylen-access",
  utantill: "utantill-access"
} as const satisfies Partial<Record<ApplicationId, ClaimGroupId>>

const listAccessHoldersRoute = createRoute({
  method: "get",
  middleware: requireService(accessReadScope),
  path: "/access",
  operationId: "listAccessHolders",
  summary: "Lists the active Users who have a role in an application.",
  description:
    `Requires the exact ${accessReadScope} scope on the Hub API resource. The roles are those Hub ` +
    "releases when signing in to the application, and `userId` is the `sub` of that sign-in.",
  tags: ["applications"],
  security: serviceSecurity,
  request: { query: z.object({ app: z.enum(Object.keys(claimGroupOf) as (keyof typeof claimGroupOf)[]) }) },
  responses: {
    200: jsonResponse(
      "Everyone with a role now.",
      z
        .object({ items: z.array(z.object({ userId: z.string(), roles: z.array(z.string()) })) })
        .openapi("AccessHolders")
    ),
    400: errorResponses[400],
    ...serviceErrorResponses
  }
})

export const accessRouter = createRouter().openapi(listAccessHoldersRoute, async (c) =>
  c.json({ items: await listAccessHolders(c.var.services.database, claimGroupOf[c.req.valid("query").app]) }, 200)
)
