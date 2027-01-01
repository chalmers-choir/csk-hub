import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, instant, jsonResponse } from "@/core/http"
import { listUsers } from "../service"
import { readFailures, type UsersEnv } from "./context"

const AdministeredUserSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    username: z.string().nullable(),
    email: z.string(),
    emailVerified: z.boolean(),
    hasPassword: z.boolean().openapi({ description: "False until the User completes activation." }),
    twoFactorEnabled: z.boolean(),
    role: z.string().nullable(),
    deactivated: z.boolean().nullable(),
    associationStatus: z.enum(ASSOCIATION_STATUS_VALUES).nullable(),
    lastSignedInAt: instant()
      .nullable()
      .openapi({ description: "Null when the time is unknown or they never signed in." }),
    neverSignedIn: z.boolean(),
    joinedAt: z.iso.date()
  })
  .openapi("AdministeredUser")

const listUsersRoute = createRoute({
  method: "get",
  path: "/users",
  operationId: "listUsers",
  summary: "Every User with their activation and status, by name. Admins only.",
  tags: ["users"],
  responses: {
    200: jsonResponse("Users.", z.object({ items: z.array(AdministeredUserSchema) }).openapi("AdministeredUsers")),
    ...readFailures
  }
})

/** Every User, for the user administration page. */
export const userListRouter = createRouter<UsersEnv>().openapi(listUsersRoute, async (c) => {
  const users = await listUsers(c.var.administration.database)
  return c.json(
    {
      items: users.map((item) => ({
        ...item,
        lastSignedInAt: item.lastSignedInAt?.toISOString() ?? null,
        hasPassword: Boolean(item.hasPassword),
        twoFactorEnabled: Boolean(item.twoFactorEnabled)
      }))
    },
    200
  )
})
