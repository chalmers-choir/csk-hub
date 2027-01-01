import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, createRouter, jsonBody, requireMember } from "@/core/http"
import {
  correctChoirPlacement,
  deleteChoirPlacement,
  recordChoirPlacement,
  recordMembership
} from "@/features/org-structure"
import {
  day,
  dayAfter,
  GroupTypeSchema,
  organisationManager,
  organisationViolations,
  organisationYear,
  runCommand,
  userId,
  VoiceDivisionSchema,
  VoiceFamilySchema
} from "@/features/org-structure/http"

const memberParams = z.object({ userId })
const placementParams = z.object({ membershipId: z.uuid() })

const placementFields = {
  choirId: z.uuid(),
  startDate: day(),
  lastDay: day().optional().openapi({ description: "Inclusive. Without it the placement has no end." }),
  voices: z
    .array(z.object({ startDate: day(), voice: VoiceDivisionSchema }))
    .openapi({ description: "In order; the first starts on the placement's first day." })
}

const recordChoirPlacementRoute = createRoute({
  method: "post",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/members/{userId}/choir-placements",
  operationId: "recordChoirPlacement",
  summary: "Records a past, current or planned period in a Choir, with the Voices sung during it.",
  tags: ["org-structure"],
  request: { params: memberParams, ...jsonBody(z.object(placementFields).openapi("ChoirPlacementRecord")) },
  responses: { ...commandResponses("Recorded."), 409: organisationViolations }
})

const correctChoirPlacementRoute = createRoute({
  method: "put",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/choir-placements/{membershipId}",
  operationId: "correctChoirPlacement",
  summary: "Corrects a mistaken Choir placement and its Voices.",
  tags: ["org-structure"],
  request: { params: placementParams, ...jsonBody(z.object(placementFields).openapi("ChoirPlacementCorrection")) },
  responses: { ...commandResponses("Corrected."), 409: organisationViolations }
})

const deleteChoirPlacementRoute = createRoute({
  method: "delete",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/choir-placements/{membershipId}",
  operationId: "deleteChoirPlacement",
  summary: "Deletes a mistaken Choir placement and its Voices, as if it never existed.",
  tags: ["org-structure"],
  request: { params: placementParams },
  responses: { ...commandResponses("Deleted."), 409: organisationViolations }
})

const recordMemberMembershipRoute = createRoute({
  method: "post",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/members/{userId}/memberships",
  operationId: "recordMemberMembership",
  summary: "Records a Membership of a Group, or of a type's annual Group in a year, set up if need be.",
  tags: ["org-structure"],
  request: {
    params: memberParams,
    ...jsonBody(
      z
        .object({
          groupId: z.uuid().optional(),
          groupType: GroupTypeSchema.optional(),
          organisationYear: organisationYear.optional(),
          voice: VoiceDivisionSchema.optional(),
          voiceFamily: VoiceFamilySchema.optional(),
          startDate: day(),
          lastDay: day().optional().openapi({ description: "Inclusive. Without it, an annual Group's year end." })
        })
        .refine(
          ({ groupId, groupType, organisationYear }) =>
            (groupId !== undefined) !== (groupType !== undefined && organisationYear !== undefined),
          { error: "missing-target", path: ["groupId"] }
        )
        .openapi("MemberMembershipRecord")
    )
  },
  responses: { ...commandResponses("Recorded."), 409: organisationViolations }
})

function placement({
  lastDay,
  ...input
}: {
  choirId: string
  startDate: string
  lastDay?: string
  voices: { startDate: string; voice: z.infer<typeof VoiceDivisionSchema> }[]
}) {
  return { ...input, endDate: lastDay ? dayAfter(lastDay) : null }
}

/** What only one person's history offers: Choir placements with their Voices, and Memberships of earlier years. */
export const memberRecordsRouter = createRouter()
  .openapi(recordChoirPlacementRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const input = placement(c.req.valid("json"))
    return runCommand(c, "recordChoirPlacement", (database) => recordChoirPlacement(database, { ...input, userId }))
  })
  .openapi(correctChoirPlacementRoute, async (c) => {
    const { membershipId } = c.req.valid("param")
    const input = placement(c.req.valid("json"))
    return runCommand(c, "correctChoirPlacement", (database) =>
      correctChoirPlacement(database, { ...input, membershipId })
    )
  })
  .openapi(deleteChoirPlacementRoute, async (c) =>
    runCommand(c, "deleteChoirPlacement", (database) => deleteChoirPlacement(database, c.req.valid("param")))
  )
  .openapi(recordMemberMembershipRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const { groupId, groupType, organisationYear, lastDay, ...input } = c.req.valid("json")
    // The schema requires one of the two ways to name the Group.
    const target =
      groupType !== undefined && organisationYear !== undefined
        ? { groupType, organisationYear }
        : { groupId: groupId as string }
    return runCommand(c, "recordMemberMembership", (database) =>
      recordMembership(database, { ...input, userId, target, endDate: lastDay ? dayAfter(lastDay) : undefined })
    )
  })
