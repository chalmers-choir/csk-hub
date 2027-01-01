import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { associationStatusSchema } from "@csk-hub/shared/features/user-management/association"
import { createRoute, z } from "@hono/zod-openapi"
import { apiError, commandResponses, createRouter, jsonBody, jsonResponse } from "@/core/http"
import { GroupLabelSchema } from "@/features/org-structure"
import { changeAssociationStatusCommand, getDeparturePreview } from "../association"
import { readFailures, unavailable, userNotFound, userParams, type UsersEnv } from "./context"

const changeAssociationStatusRoute = createRoute({
  method: "post",
  path: "/users/{userId}/association-status",
  operationId: "changeAssociationStatus",
  summary: "Sets a User's Association membership status, or clears it. Admins only.",
  description:
    "Becoming `former` ends the User's current Group Memberships and Position appointments today and cancels later ones, " +
    "all with the status change. Becoming `active` or `passive` restores withdrawn Hub access.",
  tags: ["users"],
  request: {
    params: userParams,
    ...jsonBody(z.object({ status: associationStatusSchema }).openapi("AssociationStatusChange"))
  },
  responses: { ...commandResponses("Done."), 404: userNotFound, 500: unavailable }
})

const DepartureGroupSchema = GroupLabelSchema.extend({ id: z.string() }).openapi("DepartureGroup")
const DepartingPeriodSchema = z.object({
  id: z.string(),
  startDate: z.iso.date(),
  endDate: z.iso.date().nullable(),
  outcome: z.enum(["end", "cancel"]).openapi({
    description: "`end` closes the period today; `cancel` removes one that would begin today or later."
  })
})

const getDeparturePreviewRoute = createRoute({
  method: "get",
  path: "/users/{userId}/departure",
  operationId: "getDeparturePreview",
  summary: "What marking a User Former today would end and cancel. Admins only.",
  tags: ["users"],
  request: { params: userParams },
  responses: {
    200: jsonResponse(
      "The Memberships and appointments that departure changes, and whether the User keeps the Admin role.",
      z
        .object({
          memberships: z.array(DepartingPeriodSchema.extend({ group: DepartureGroupSchema })),
          appointments: z.array(
            DepartingPeriodSchema.extend({
              positionCode: z.enum(PositionCode),
              context: DepartureGroupSchema,
              organisationYear: z.int().nullable()
            })
          ),
          keepsAdminRole: z.boolean()
        })
        .openapi("DeparturePreview")
    ),
    ...readFailures,
    404: userNotFound
  }
})

/** A User's Association membership status, and what leaving CSK would end. */
export const associationRouter = createRouter<UsersEnv>()
  .openapi(changeAssociationStatusRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const { status } = c.req.valid("json")
    const result = await changeAssociationStatusCommand(c.var.administration, { userId, status })
    if (result.ok) return c.body(null, 204)
    if (result.error === "user-not-found") return apiError(c, 404, "USER_NOT_FOUND")
    return apiError(c, 500, "UNAVAILABLE")
  })
  .openapi(getDeparturePreviewRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const preview = await getDeparturePreview(c.var.administration.database, { userId })
    if (!preview) return apiError(c, 404, "USER_NOT_FOUND")
    return c.json(preview, 200)
  })
