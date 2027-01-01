import { GroupType } from "@csk-hub/shared/core/org-structure"
import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, errorResponses, jsonBody, jsonResponse, notFound } from "@/core/http"
import { createOrganisationGroup } from "../group-management"
import { loadGigGroup, loadGigGroups } from "../read-models/admin-pages"
import { refillGigGroup } from "../roster-commands"
import {
  createOrganisationRouter,
  gigGroupManager,
  readFailures,
  runCommand,
  userId,
  withGigManagement
} from "./organisation"
import {
  day,
  GroupNameSchema,
  groupParams,
  OrganisationPermissionsSchema,
  organisationViolations,
  PersonSchema,
  PositionSlotSchema,
  RosterMemberSchema,
  VoiceDivisionSchema
} from "./schemas"

const GigGroupSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    active: z.boolean(),
    members: z.array(RosterMemberSchema).openapi({ description: "Current and planned." }),
    leader: PositionSlotSchema
  })
  .openapi("GigGroup")

const GigGroupSummarySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    active: z.boolean(),
    voices: z.array(VoiceDivisionSchema).openapi({ description: "Of those singing in it today." })
  })
  .openapi("GigGroupSummary")

const getGigGroupsRoute = createRoute({
  middleware: gigGroupManager,
  method: "get",
  path: "/organisation/gig-groups",
  operationId: "getGigGroups",
  summary: "Every gig group, archived ones included, with the Voices singing in it today.",
  tags: ["org-structure"],
  responses: {
    200: jsonResponse(
      "The gig groups.",
      z
        .object({ gigGroups: z.array(GigGroupSummarySchema), permissions: OrganisationPermissionsSchema })
        .openapi("GigGroupList")
    ),
    ...readFailures
  }
})

const getGigGroupRoute = createRoute({
  middleware: gigGroupManager,
  method: "get",
  path: "/organisation/gig-groups/{groupId}",
  operationId: "getGigGroup",
  summary: "One gig group's line-up and Gigledare, with everyone who could join.",
  tags: ["org-structure"],
  request: { params: groupParams },
  responses: {
    200: jsonResponse(
      "The gig group.",
      z
        .object({
          today: day(),
          gigGroup: GigGroupSchema,
          people: z.array(PersonSchema),
          permissions: OrganisationPermissionsSchema
        })
        .openapi("GigGroupDetail")
    ),
    400: errorResponses[400],
    ...readFailures,
    404: errorResponses[404]
  }
})

const createGigGroupRoute = createRoute({
  middleware: gigGroupManager,
  method: "post",
  path: "/organisation/gig-groups",
  operationId: "createGigGroup",
  summary: "Creates a gig group.",
  tags: ["org-structure"],
  request: jsonBody(GroupNameSchema),
  responses: { ...commandResponses("Created."), 409: organisationViolations }
})

const refillGigGroupRoute = createRoute({
  middleware: gigGroupManager,
  method: "post",
  path: "/organisation/gig-groups/{groupId}/refill",
  operationId: "refillGigGroup",
  summary: "Changes a gig group's line-up in one go. All of it happens, or none.",
  description: "Leavers are gone and joiners are in from `date`. A leaving Gigledare stops leading.",
  tags: ["org-structure"],
  request: {
    params: groupParams,
    ...jsonBody(
      z
        .object({
          date: day(),
          leave: z.array(z.uuid()).openapi({ description: "Membership ids." }),
          voices: z.array(z.object({ membershipId: z.uuid(), voice: VoiceDivisionSchema })),
          join: z.array(z.object({ userId, voice: VoiceDivisionSchema }))
        })
        .openapi("GigGroupRefill")
    )
  },
  responses: { ...commandResponses("Changed."), 409: organisationViolations }
})

/** Gig groups and their line-ups, which gig coordinators manage without broad organisation access. */
export const gigGroupsRouter = createOrganisationRouter()
  .openapi(getGigGroupsRoute, async (c) =>
    withGigManagement(c, async (tx) =>
      c.json({ gigGroups: await loadGigGroups(tx), permissions: { manage: true } }, 200)
    )
  )
  .openapi(getGigGroupRoute, async (c) => {
    return withGigManagement(c, async (tx) => {
      const loaded = await loadGigGroup(tx, c.req.valid("param").groupId)
      if (!loaded) return notFound(c)
      return c.json({ ...loaded, permissions: { manage: true } }, 200)
    })
  })
  .openapi(createGigGroupRoute, async (c) => {
    const { name } = c.req.valid("json")
    return withGigManagement(c, (tx) =>
      runCommand(
        c,
        "createGigGroup",
        (database) => createOrganisationGroup(database, { name, type: GroupType.GigGroup }),
        tx
      )
    )
  })
  .openapi(refillGigGroupRoute, async (c) => {
    const { groupId } = c.req.valid("param")
    const input = c.req.valid("json")
    return withGigManagement(c, (tx, scope) => {
      scope.requireGigGroup(groupId)
      return runCommand(c, "refillGigGroup", (database) => refillGigGroup(database, { ...input, groupId }), tx)
    })
  })
