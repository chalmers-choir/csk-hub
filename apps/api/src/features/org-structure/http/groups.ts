import { createRoute } from "@hono/zod-openapi"
import { commandResponses, jsonBody } from "@/core/http"
import { archiveGroup, renameGroup } from "../group-management"
import { createOrganisationRouter, gigGroupManager, runCommand, withGigManagement } from "./organisation"
import { GroupNameSchema, groupParams, organisationViolations } from "./schemas"

const renameGroupRoute = createRoute({
  middleware: gigGroupManager,
  method: "put",
  path: "/organisation/groups/{groupId}/name",
  operationId: "renameGroup",
  summary: "Renames a Group that carries a name of its own.",
  tags: ["org-structure"],
  request: { params: groupParams, ...jsonBody(GroupNameSchema) },
  responses: { ...commandResponses("Renamed."), 409: organisationViolations }
})

const archiveGroupRoute = createRoute({
  middleware: gigGroupManager,
  method: "post",
  path: "/organisation/groups/{groupId}/archive",
  operationId: "archiveGroup",
  summary: "Archives a non-annual Group; a Choir takes its Sections with it. Its history stays.",
  tags: ["org-structure"],
  request: { params: groupParams },
  responses: { ...commandResponses("Archived."), 409: organisationViolations }
})

/** The name and archiving of any Group. A gig coordinator may change only gig groups. */
export const groupsRouter = createOrganisationRouter()
  .openapi(renameGroupRoute, async (c) => {
    const { groupId } = c.req.valid("param")
    const { name } = c.req.valid("json")
    return withGigManagement(c, (tx, scope) => {
      scope.requireGigGroup(groupId)
      return runCommand(c, "renameGroup", (database) => renameGroup(database, { groupId, name }), tx)
    })
  })
  .openapi(archiveGroupRoute, async (c) => {
    const { groupId } = c.req.valid("param")
    return withGigManagement(c, (tx, scope) => {
      scope.requireGigGroup(groupId)
      return runCommand(c, "archiveGroup", (database) => archiveGroup(database, groupId), tx)
    })
  })
