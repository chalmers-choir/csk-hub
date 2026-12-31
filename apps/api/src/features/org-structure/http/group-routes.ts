import { stockholmToday } from "@csk-hub/shared/core/dates"
import { COMMITTEE_TYPES, GroupType } from "@csk-hub/shared/core/org-structure"
import { NAME_MAX_LENGTH } from "@csk-hub/shared/features/org-structure/limits"
import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, errorResponses, jsonBody, jsonResponse, notFound } from "@/core/http"
import { removeDirectMembership } from "../direct-membership"
import { archiveGroup, createOrganisationGroup, renameGroup } from "../group-management"
import { loadCommittees, loadGigGroup, loadGigGroups } from "../read-models/admin-pages"
import { addGroupMembers, refillGigGroup } from "../roster-commands"
import {
  createOrganisationRouter,
  dayAfter,
  gigGroupManager,
  organisationYear,
  permissionsOf,
  readFailures,
  runCommand,
  userId,
  withGigManagement,
  yearQuery
} from "./organisation"
import {
  ChoirStructureSchema,
  day,
  GroupTypeSchema,
  HelperNoticesSchema,
  IdName,
  OrganisationPermissionsSchema,
  organisationViolations,
  PersonSchema,
  PositionSlotSchema,
  VoiceDivisionSchema,
  VoiceFamilySchema,
  yearContextFields
} from "./schemas"

/* Committees, Other Groups and gig groups: their rosters and everyday changes. */

const groupName = z.string().trim().min(1).max(NAME_MAX_LENGTH)
const groupParams = z.object({ groupId: z.uuid() })
const GroupNameSchema = z.object({ name: groupName }).openapi("GroupNameInput")

const RosterMemberSchema = z
  .object({
    membershipId: z.string(),
    userId: z.string(),
    name: z.string(),
    voice: VoiceDivisionSchema.nullable(),
    voiceFamily: VoiceFamilySchema.nullable(),
    choirs: z.array(IdName),
    startDate: day(),
    endDate: day().nullable().openapi({ description: "Exclusive." })
  })
  .openapi("RosterMember")

const CommitteeSchema = z
  .object({
    key: z.string().openapi({ description: "The Group type, or an Other Group's id." }),
    type: z.enum([...COMMITTEE_TYPES, GroupType.Other]),
    groupId: z.string().nullable().openapi({ description: "Null while the year's Group is not set up." }),
    name: z.string().nullable().openapi({ description: "Null for a committee named by its type." }),
    organisationYear: z.int().nullable().openapi({ description: "Null for an ongoing Group." }),
    members: z.array(RosterMemberSchema),
    slots: z.array(PositionSlotSchema).openapi({ description: "The Positions that grant the committee." }),
    gaps: z.object({ vacant: z.int(), families: z.array(z.string()), choirs: z.array(z.string()) })
  })
  .openapi("CommitteeOverview")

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

const getCommitteesRosterRoute = createRoute({
  method: "get",
  path: "/organisation/committees",
  operationId: "getCommitteesRoster",
  summary: "Every committee of a year with its members and what it is missing, then the ongoing Groups.",
  tags: ["org-structure"],
  request: { query: yearQuery },
  responses: {
    200: jsonResponse(
      "The committees.",
      z
        .object({
          ...yearContextFields,
          choirs: z.array(ChoirStructureSchema),
          committees: z.array(CommitteeSchema),
          helpers: HelperNoticesSchema,
          permissions: OrganisationPermissionsSchema
        })
        .openapi("CommitteesRoster")
    ),
    400: errorResponses[400],
    ...readFailures
  }
})

const addOrganisationGroupMembersRoute = createRoute({
  method: "post",
  path: "/organisation/group-members",
  operationId: "addOrganisationGroupMembers",
  summary: "Adds several people to a Group at once. All are added, or none.",
  description:
    "An annual committee is named by `type` and `organisationYear`, and the first person added to the current or next year sets up that year. Any other Group is named by `groupId`.",
  tags: ["org-structure"],
  request: {
    ...jsonBody(
      z
        .object({
          groupId: z.uuid().optional(),
          type: GroupTypeSchema.optional(),
          organisationYear: organisationYear.optional(),
          userIds: z.array(userId).min(1),
          voiceFamily: VoiceFamilySchema.optional(),
          startDate: day(),
          lastDay: day().optional().openapi({ description: "Inclusive." })
        })
        .refine(
          ({ groupId, type, organisationYear }) =>
            groupId !== undefined || (type !== undefined && organisationYear !== undefined),
          { error: "missing-target", path: ["groupId"] }
        )
        .openapi("GroupMembersInput")
    )
  },
  responses: { ...commandResponses("Added."), 409: organisationViolations }
})

const removeGroupMemberRoute = createRoute({
  method: "post",
  path: "/organisation/memberships/{membershipId}/remove",
  operationId: "removeGroupMember",
  summary: "Ends someone's direct participation after their last day, keeping it in the Group's history.",
  tags: ["org-structure"],
  request: {
    params: z.object({ membershipId: z.uuid() }),
    ...jsonBody(
      z
        .object({
          lastDay: day()
            .optional()
            .openapi({ description: "Inclusive. Without it, removes someone who has not begun before today." })
        })
        .openapi("GroupMemberRemoval")
    )
  },
  responses: { ...commandResponses("Removed."), 409: organisationViolations }
})

const createOtherGroupRoute = createRoute({
  method: "post",
  path: "/organisation/groups",
  operationId: "createOtherGroup",
  summary: "Creates an Other Group.",
  tags: ["org-structure"],
  request: jsonBody(GroupNameSchema),
  responses: { ...commandResponses("Created."), 409: organisationViolations }
})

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

/** Committees, Other Groups and gig groups: their members, names and archiving. */
export const groupsRouter = createOrganisationRouter()
  .openapi(getCommitteesRosterRoute, async (c) =>
    c.json(
      {
        ...(await loadCommittees(c.var.services.database, c.req.valid("query").year)),
        permissions: permissionsOf(c)
      },
      200
    )
  )
  .openapi(addOrganisationGroupMembersRoute, async (c) => {
    const { groupId, type, organisationYear, userIds, voiceFamily, startDate, lastDay } = c.req.valid("json")
    // The schema requires one of the two ways to name the Group.
    const target =
      type !== undefined && organisationYear !== undefined
        ? { groupType: type, organisationYear }
        : { groupId: groupId as string }
    return runCommand(c, (database) =>
      addGroupMembers(database, {
        target,
        members: userIds.map((userId) => ({ userId, voiceFamily })),
        startDate,
        endDate: lastDay ? dayAfter(lastDay) : undefined
      })
    )
  })
  .openapi(removeGroupMemberRoute, async (c) => {
    const { membershipId } = c.req.valid("param")
    const { lastDay } = c.req.valid("json")
    return runCommand(c, (database) =>
      removeDirectMembership(database, { membershipId, date: lastDay ? dayAfter(lastDay) : stockholmToday() })
    )
  })
  .openapi(createOtherGroupRoute, async (c) => {
    const { name } = c.req.valid("json")
    return runCommand(c, (database) => createOrganisationGroup(database, { name, type: GroupType.Other }))
  })

/** Delegated gig-group routes and shared commands with an exact target check. */
export const gigGroupsRouter = createOrganisationRouter()
  .openapi(renameGroupRoute, async (c) => {
    const { groupId } = c.req.valid("param")
    const { name } = c.req.valid("json")
    return withGigManagement(c, (tx, scope) => {
      scope.requireGigGroup(groupId)
      return runCommand(c, (database) => renameGroup(database, { groupId, name }), tx)
    })
  })
  .openapi(archiveGroupRoute, async (c) => {
    const { groupId } = c.req.valid("param")
    return withGigManagement(c, (tx, scope) => {
      scope.requireGigGroup(groupId)
      return runCommand(c, (database) => archiveGroup(database, groupId), tx)
    })
  })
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
      runCommand(c, (database) => createOrganisationGroup(database, { name, type: GroupType.GigGroup }), tx)
    )
  })
  .openapi(refillGigGroupRoute, async (c) => {
    const { groupId } = c.req.valid("param")
    const input = c.req.valid("json")
    return withGigManagement(c, (tx, scope) => {
      scope.requireGigGroup(groupId)
      return runCommand(c, (database) => refillGigGroup(database, { ...input, groupId }), tx)
    })
  })
