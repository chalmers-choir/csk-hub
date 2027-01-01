import { stockholmToday } from "@csk-hub/shared/core/dates"
import { COMMITTEE_TYPES, GroupType, NAMED_COMMITTEE_TYPES } from "@csk-hub/shared/core/org-structure"
import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, errorResponses, jsonBody, jsonResponse } from "@/core/http"
import { removeDirectMembership } from "../direct-membership"
import { createOrganisationGroup } from "../group-management"
import { loadCommittees } from "../read-models/admin-pages"
import { addGroupMembers } from "../roster-commands"
import {
  createOrganisationRouter,
  dayAfter,
  organisationYear,
  permissionsOf,
  readFailures,
  runCommand,
  userId,
  yearQuery
} from "./organisation"
import {
  ErasedPeriodSchema,
  ChoirStructureSchema,
  day,
  GroupNameSchema,
  GroupTypeSchema,
  HelperNoticesSchema,
  OrganisationPermissionsSchema,
  organisationViolations,
  PositionSlotSchema,
  RosterMemberSchema,
  VoiceFamilySchema,
  yearContextFields
} from "./schemas"

const CommitteeSchema = z
  .object({
    key: z.string().openapi({ description: "The Group type, or an Other Group's id." }),
    type: z.enum([...COMMITTEE_TYPES, ...NAMED_COMMITTEE_TYPES]),
    groupId: z.string().nullable().openapi({ description: "Null while the year's Group is not set up." }),
    name: z.string().nullable().openapi({ description: "Null for a committee named by its type." }),
    organisationYear: z.int().nullable().openapi({ description: "Null for an ongoing Group." }),
    active: z.boolean().openapi({ description: "False once an ongoing Group is archived." }),
    members: z.array(RosterMemberSchema),
    erased: z
      .array(ErasedPeriodSchema)
      .openapi({ description: "In a finished year, the members who have been erased." }),
    slots: z.array(PositionSlotSchema).openapi({ description: "The Positions that grant the committee." }),
    gaps: z.object({ vacant: z.int(), families: z.array(z.string()), choirs: z.array(z.string()) })
  })
  .openapi("CommitteeOverview")

const getCommitteesRosterRoute = createRoute({
  method: "get",
  path: "/organisation/committees",
  operationId: "getCommitteesRoster",
  summary:
    "Every committee of a year with its members and what it is missing, then the ongoing Groups: those active now, or in a finished year those that had members then.",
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
  summary: "Creates a committee without a year: one for a book or an anniversary, or without a type an Other Group.",
  tags: ["org-structure"],
  request: jsonBody(
    GroupNameSchema.extend({ type: z.enum(NAMED_COMMITTEE_TYPES).optional() }).openapi("NamedCommitteeInput")
  ),
  responses: { ...commandResponses("Created."), 409: organisationViolations }
})

/** Committees and Other Groups: their rosters, and adding or removing members. */
export const committeesRouter = createOrganisationRouter()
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
    return runCommand(c, "addOrganisationGroupMembers", (database) =>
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
    return runCommand(c, "removeGroupMember", (database) =>
      removeDirectMembership(database, { membershipId, date: lastDay ? dayAfter(lastDay) : stockholmToday() })
    )
  })
  .openapi(createOtherGroupRoute, async (c) => {
    const { name, type = GroupType.Other } = c.req.valid("json")
    return runCommand(c, "createOtherGroup", (database) => createOrganisationGroup(database, { name, type }))
  })
