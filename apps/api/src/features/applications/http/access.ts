import { claimGroupIds } from "@csk-hub/shared/core/auth/oauth/catalogue"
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

const listAccessHoldersRoute = createRoute({
  method: "get",
  middleware: requireService(accessReadScope),
  path: "/access/{claimGroup}",
  operationId: "listAccessHolders",
  summary: "Lists the active Users who have a role in an application.",
  description:
    `Requires the exact ${accessReadScope} scope on the Hub API resource. The roles are those the claim ` +
    "group releases at sign-in, and `userId` is the `sub` of that sign-in.",
  tags: ["applications"],
  security: serviceSecurity,
  request: { params: z.object({ claimGroup: z.enum(claimGroupIds) }) },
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
  c.json({ items: await listAccessHolders(c.var.services.database, c.req.valid("param").claimGroup) }, 200)
)
