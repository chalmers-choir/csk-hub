import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, errorResponses, jsonBody, jsonResponse, notFound } from "@/core/http"
import {
  correctChoirPlacement,
  deleteAppointment,
  deleteChoirPlacement,
  deleteDirectMembership,
  recordChoirPlacement,
  recordMembership
} from "../member-history"
import { getMemberHistory } from "../read-models/member-history"
import { GroupLabelSchema } from "./group-label"
import { createOrganisationRouter, dayAfter, organisationYear, readFailures, runCommand, userId } from "./organisation"
import {
  day,
  GroupTypeSchema,
  organisationViolations,
  PositionCodeSchema,
  VoiceDivisionSchema,
  VoiceFamilySchema,
  VoiceSchema
} from "./schemas"

/* One person's history: reading it, recording and correcting Choir placements, and deleting mistaken records. */

const memberParams = z.object({ userId })
const membershipParams = z.object({ membershipId: z.uuid() })

const label = GroupLabelSchema
const exclusiveEnd = day().nullable().openapi({ description: "Exclusive." })

const MemberHistorySchema = z
  .object({
    person: z.object({ id: z.string(), name: z.string() }),
    placements: z.array(
      z
        .object({
          membershipId: z.string(),
          choirId: z.string(),
          startDate: day(),
          endDate: exclusiveEnd,
          voices: z.array(
            z.object({ sectionId: z.string(), voice: VoiceDivisionSchema, startDate: day(), endDate: exclusiveEnd })
          )
        })
        .openapi("HistoryChoirPlacement")
    ),
    appointments: z.array(
      z
        .object({
          id: z.string(),
          positionCode: PositionCodeSchema,
          contextGroupId: z.string(),
          contextLabel: label,
          organisationYear: z.int().nullable(),
          startDate: day(),
          endDate: exclusiveEnd
        })
        .openapi("MemberTenure")
    ),
    memberships: z
      .array(
        z
          .object({
            id: z.string(),
            groupId: z.string(),
            label,
            type: GroupTypeSchema,
            organisationYear: z.int().nullable(),
            voice: VoiceDivisionSchema.nullable(),
            voiceFamily: VoiceFamilySchema.nullable(),
            startDate: day(),
            endDate: exclusiveEnd
          })
          .openapi("MemberGroupMembership")
      )
      .openapi({ description: "Memberships outside the Choirs and their Sections." }),
    choirs: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        active: z.boolean(),
        sections: z.array(z.object({ id: z.string(), voice: VoiceSchema, active: z.boolean() }))
      })
    ),
    groups: z
      .array(z.object({ id: z.string(), label, type: GroupTypeSchema, active: z.boolean() }))
      .openapi({ description: "The Groups without a year that take Members directly, archived ones included." })
  })
  .openapi("MemberHistory")

const placementFields = {
  choirId: z.uuid(),
  startDate: day(),
  lastDay: day().optional().openapi({ description: "Inclusive. Without it the placement has no end." }),
  voices: z
    .array(z.object({ startDate: day(), voice: VoiceDivisionSchema }))
    .openapi({ description: "In order; the first starts on the placement's first day." })
}

const getMemberHistoryRoute = createRoute({
  method: "get",
  path: "/organisation/members/{userId}/history",
  operationId: "getMemberHistory",
  summary: "Everything one person has been part of: Choir placements, Positions and Group Memberships.",
  tags: ["org-structure"],
  request: { params: memberParams },
  responses: {
    200: jsonResponse("The history.", MemberHistorySchema),
    ...readFailures,
    404: errorResponses[404]
  }
})

const recordChoirPlacementRoute = createRoute({
  method: "post",
  path: "/organisation/members/{userId}/choir-placements",
  operationId: "recordChoirPlacement",
  summary: "Records a past, current or planned period in a Choir, with the Voices sung during it.",
  tags: ["org-structure"],
  request: { params: memberParams, ...jsonBody(z.object(placementFields).openapi("ChoirPlacementRecord")) },
  responses: { ...commandResponses("Recorded."), 409: organisationViolations }
})

const correctChoirPlacementRoute = createRoute({
  method: "put",
  path: "/organisation/choir-placements/{membershipId}",
  operationId: "correctChoirPlacement",
  summary: "Corrects a mistaken Choir placement and its Voices.",
  tags: ["org-structure"],
  request: { params: membershipParams, ...jsonBody(z.object(placementFields).openapi("ChoirPlacementCorrection")) },
  responses: { ...commandResponses("Corrected."), 409: organisationViolations }
})

const deleteChoirPlacementRoute = createRoute({
  method: "delete",
  path: "/organisation/choir-placements/{membershipId}",
  operationId: "deleteChoirPlacement",
  summary: "Deletes a mistaken Choir placement and its Voices, as if it never existed.",
  tags: ["org-structure"],
  request: { params: membershipParams },
  responses: { ...commandResponses("Deleted."), 409: organisationViolations }
})

const recordMemberMembershipRoute = createRoute({
  method: "post",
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
          { message: "missing-target", path: ["groupId"] }
        )
        .openapi("MemberMembershipRecord")
    )
  },
  responses: { ...commandResponses("Recorded."), 409: organisationViolations }
})

const deleteMembershipRoute = createRoute({
  method: "delete",
  path: "/organisation/memberships/{membershipId}",
  operationId: "deleteMembership",
  summary: "Deletes a mistaken Membership, as if it never existed.",
  tags: ["org-structure"],
  request: { params: membershipParams },
  responses: { ...commandResponses("Deleted."), 409: organisationViolations }
})

const deleteAppointmentRoute = createRoute({
  method: "delete",
  path: "/organisation/appointments/{appointmentId}",
  operationId: "deleteAppointment",
  summary: "Deletes a mistaken tenure, as if it never existed.",
  tags: ["org-structure"],
  request: { params: z.object({ appointmentId: z.uuid() }) },
  responses: { ...commandResponses("Deleted."), 409: organisationViolations }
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

/** One person's history, and the commands only it offers. */
export const memberHistoryRouter = createOrganisationRouter()
  .openapi(getMemberHistoryRoute, async (c) => {
    const history = await getMemberHistory(c.var.services.database, c.req.valid("param").userId)
    if (!history) return notFound(c)
    return c.json(history, 200)
  })
  .openapi(recordChoirPlacementRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const input = placement(c.req.valid("json"))
    return runCommand(c, (database) => recordChoirPlacement(database, { ...input, userId }))
  })
  .openapi(correctChoirPlacementRoute, async (c) => {
    const { membershipId } = c.req.valid("param")
    const input = placement(c.req.valid("json"))
    return runCommand(c, (database) => correctChoirPlacement(database, { ...input, membershipId }))
  })
  .openapi(deleteChoirPlacementRoute, async (c) =>
    runCommand(c, (database) => deleteChoirPlacement(database, c.req.valid("param")))
  )
  .openapi(recordMemberMembershipRoute, async (c) => {
    const { userId } = c.req.valid("param")
    const { groupId, groupType, organisationYear, lastDay, ...input } = c.req.valid("json")
    // The schema requires one of the two ways to name the Group.
    const target =
      groupType !== undefined && organisationYear !== undefined
        ? { groupType, organisationYear }
        : { groupId: groupId as string }
    return runCommand(c, (database) =>
      recordMembership(database, { ...input, userId, target, endDate: lastDay ? dayAfter(lastDay) : undefined })
    )
  })
  .openapi(deleteMembershipRoute, async (c) =>
    runCommand(c, (database) => deleteDirectMembership(database, c.req.valid("param")))
  )
  .openapi(deleteAppointmentRoute, async (c) =>
    runCommand(c, (database) => deleteAppointment(database, c.req.valid("param")))
  )
