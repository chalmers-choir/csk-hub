import { createRoute, z } from "@hono/zod-openapi"
import { errorResponses, jsonResponse, requireMember } from "@/core/http"
import { getOrgAttention, loadBoard, loadChoirPositions, loadChoirs } from "../read-models/admin-pages"
import { createOrganisationRouter, permissionsOf, readFailures, yearQuery } from "./organisation"
import {
  ChoirStructureSchema,
  day,
  GroupTypeSchema,
  HelperNoticesSchema,
  OrganisationPermissionsSchema,
  PersonSchema,
  PositionCodeSchema,
  PositionSlotSchema,
  yearContextFields
} from "./schemas"

const DependentAppointmentSchema = z
  .object({
    userId: z.string(),
    positionCode: PositionCodeSchema,
    contextGroupId: z.string(),
    contextType: GroupTypeSchema,
    choirId: z.string().nullable()
  })
  .openapi("DependentAppointment", {
    description: "A current or planned appointment that ends with a singer's place in their Choir or Section."
  })

const getAdminOverviewRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/admin/overview",
  operationId: "getAdminOverview",
  summary: "What the Admin overview shows beside its links: what needs attention this year.",
  tags: ["org-structure"],
  responses: {
    200: jsonResponse(
      "The overview.",
      z
        .object({
          attention: z
            .object({
              unplaced: z.int().openapi({ description: "Active Users in no Choir and not about to join one." }),
              board: z.int().openapi({ description: "Vacant Board Positions." }),
              choirPositions: z.int().openapi({ description: "Vacant Choir and Section Positions." }),
              committees: z
                .int()
                .openapi({ description: "Vacant committee Positions and missing Voice families or Choirs." })
            })
            .nullable()
            .openapi({ description: "Null for an Admin who may not manage the organisation." })
        })
        .openapi("AdminOverview")
    ),
    ...readFailures
  }
})

const getChoirsRosterRoute = createRoute({
  method: "get",
  path: "/organisation/choirs",
  operationId: "getChoirsRoster",
  summary: "Every singer by Choir and Section, for the Choirs and voices page.",
  tags: ["org-structure"],
  responses: {
    200: jsonResponse(
      "The Choirs.",
      z
        .object({
          today: day(),
          choirs: z.array(ChoirStructureSchema),
          people: z.array(PersonSchema),
          dependents: z.array(DependentAppointmentSchema),
          permissions: OrganisationPermissionsSchema
        })
        .openapi("ChoirsRoster")
    ),
    ...readFailures
  }
})

const getBoardRosterRoute = createRoute({
  method: "get",
  path: "/organisation/board",
  operationId: "getBoardRoster",
  summary: "The Board's Positions in one Organisational year.",
  tags: ["org-structure"],
  request: { query: yearQuery },
  responses: {
    200: jsonResponse(
      "The Board.",
      z
        .object({
          ...yearContextFields,
          slots: z.array(PositionSlotSchema),
          helpers: HelperNoticesSchema,
          permissions: OrganisationPermissionsSchema
        })
        .openapi("BoardRoster")
    ),
    400: errorResponses[400],
    ...readFailures
  }
})

const getChoirPositionsRosterRoute = createRoute({
  method: "get",
  path: "/organisation/choir-positions",
  operationId: "getChoirPositionsRoster",
  summary: "Each Choir's Positions, the annual ones for this year and next, and the Stämföräldrar.",
  tags: ["org-structure"],
  responses: {
    200: jsonResponse(
      "The Choir Positions.",
      z
        .object({
          ...yearContextFields,
          choirs: z.array(ChoirStructureSchema),
          slots: z.array(PositionSlotSchema).openapi({ description: "This year's." }),
          nextSlots: z.array(PositionSlotSchema).openapi({ description: "Next year's annual ones." }),
          parents: z
            .array(PositionSlotSchema)
            .openapi({ description: "Those that grant the Parents' meeting, the Board's included." }),
          helpers: HelperNoticesSchema,
          nextHelpers: HelperNoticesSchema,
          permissions: OrganisationPermissionsSchema
        })
        .openapi("ChoirPositionsRoster")
    ),
    ...readFailures
  }
})

/** What the Admin overview, Choirs, Board and Choir Positions pages show. */
export const adminPagesRouter = createOrganisationRouter()
  .openapi(getAdminOverviewRoute, async (c) => {
    const { authorization } = c.var
    authorization.requirePermission({ action: "admin.access" })
    const attention = authorization.can({ action: "org.manage" })
      ? await getOrgAttention(c.var.services.database)
      : null
    return c.json({ attention }, 200)
  })
  .openapi(getChoirsRosterRoute, async (c) =>
    c.json({ ...(await loadChoirs(c.var.services.database)), permissions: permissionsOf(c) }, 200)
  )
  .openapi(getBoardRosterRoute, async (c) =>
    c.json(
      { ...(await loadBoard(c.var.services.database, c.req.valid("query").year)), permissions: permissionsOf(c) },
      200
    )
  )
  .openapi(getChoirPositionsRosterRoute, async (c) =>
    c.json({ ...(await loadChoirPositions(c.var.services.database)), permissions: permissionsOf(c) }, 200)
  )
