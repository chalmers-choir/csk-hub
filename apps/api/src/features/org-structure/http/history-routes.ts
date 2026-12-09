import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, errorResponses, jsonBody, jsonResponse, notFound } from "@/core/http"
import { addDirectMembership, correctDirectMembership } from "../direct-membership"
import { cskToday } from "../effective-reads"
import { correctTenure, recordTenure } from "../member-history"
import { getGroupHistory } from "../read-models/group-history"
import { GroupLabelSchema } from "./group-label"
import {
  createOrganisationRouter,
  dayAfter,
  organisationYear,
  permissionsOf,
  readFailures,
  runCommand,
  userId
} from "./organisation"
import {
  day,
  GroupTypeSchema,
  OrganisationPermissionsSchema,
  organisationViolations,
  PersonSchema,
  PositionCodeSchema,
  VoiceDivisionSchema,
  VoiceFamilySchema,
  VoiceSchema
} from "./schemas"

/* Group history: reading it, and recording or correcting past, present and planned participation. */

const groupParams = z.object({ groupId: z.uuid() })

const membershipFields = {
  startDate: day(),
  lastDay: day().optional().openapi({ description: "Inclusive. Without it the membership has no end." }),
  voice: VoiceDivisionSchema.optional(),
  voiceFamily: VoiceFamilySchema.optional()
}

const tenureFields = {
  userId,
  positionCode: PositionCodeSchema,
  contextGroupId: z.uuid().optional().openapi({
    description: "Without it, a Position held in an annual Group is held in that of its year, set up if need be."
  }),
  organisationYear: organisationYear.optional(),
  startDate: day(),
  lastDay: day().optional().openapi({ description: "Inclusive." })
}

const HistoryTenureFields = {
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  positionCode: PositionCodeSchema,
  contextGroupId: z.string(),
  organisationYear: z.int().nullable(),
  startDate: day(),
  endDate: day().nullable().openapi({ description: "Exclusive." })
}

const HistoryTenureSchema = z.object(HistoryTenureFields).openapi("HistoryTenure")

const GroupHistoryFields = {
  group: z.object({
    id: z.string(),
    label: GroupLabelSchema,
    type: GroupTypeSchema,
    active: z.boolean(),
    organisationYear: z.int().nullable()
  }),
  sectionVoice: VoiceSchema.nullable(),
  memberships: z.array(
    z
      .object({
        id: z.string(),
        userId: z.string(),
        groupId: z.string(),
        name: z.string(),
        startDate: day(),
        endDate: day().nullable().openapi({ description: "Exclusive." }),
        voice: VoiceDivisionSchema.nullable(),
        voiceFamily: VoiceFamilySchema.nullable()
      })
      .openapi("HistoryMembership")
  ),
  appointments: z.array(HistoryTenureSchema).openapi({ description: "Positions held in this Group." }),
  granted: z
    .array(z.object({ ...HistoryTenureFields, contextLabel: GroupLabelSchema }).openapi("GrantedTenure"))
    .openapi({ description: "Held elsewhere, with Membership here." }),
  contexts: z
    .array(z.object({ id: z.string(), organisationYear: z.int().nullable(), label: GroupLabelSchema }))
    .openapi({ description: "The Groups a record could belong to instead of this one." }),
  placementSections: z
    .array(z.object({ id: z.string(), active: z.boolean(), voice: VoiceSchema, label: GroupLabelSchema }))
    .openapi({ description: "The Sections of this Section's Choir, archived ones included." }),
  years: z.array(z.int()).openapi({ description: "For a Choir's annual Positions, newest first." }),
  positionCodes: z.array(PositionCodeSchema),
  people: z.array(PersonSchema)
}

const getGroupHistoryRoute = createRoute({
  method: "get",
  path: "/organisation/groups/{groupId}/history",
  operationId: "getGroupHistory",
  summary: "A Group's past, present and planned participation.",
  tags: ["org-structure"],
  request: { params: groupParams },
  responses: {
    200: jsonResponse(
      "The history.",
      z
        .object({ today: day(), ...GroupHistoryFields, permissions: OrganisationPermissionsSchema })
        .openapi("GroupHistory")
    ),
    400: errorResponses[400],
    ...readFailures,
    404: errorResponses[404]
  }
})

const recordMembershipRoute = createRoute({
  method: "post",
  path: "/organisation/groups/{groupId}/memberships",
  operationId: "recordMembership",
  summary: "Records a past, current or planned membership of a Group.",
  tags: ["org-structure"],
  request: {
    params: groupParams,
    ...jsonBody(z.object({ userId, ...membershipFields }).openapi("MembershipRecord"))
  },
  responses: { ...commandResponses("Recorded."), 409: organisationViolations }
})

const correctMembershipRoute = createRoute({
  method: "put",
  path: "/organisation/memberships/{membershipId}",
  operationId: "correctMembership",
  summary: "Corrects a mistaken membership record, keeping its identity.",
  description: "Only a Section membership can move, to another Section of the same Choir.",
  tags: ["org-structure"],
  request: {
    params: z.object({ membershipId: z.uuid() }),
    ...jsonBody(z.object({ groupId: z.uuid(), ...membershipFields }).openapi("MembershipCorrection"))
  },
  responses: { ...commandResponses("Corrected."), 409: organisationViolations }
})

const recordAppointmentRoute = createRoute({
  method: "post",
  path: "/organisation/appointments",
  operationId: "recordAppointment",
  summary: "Records a tenure of a Position, only where nobody else is recorded.",
  description: "The year is read only for an annual Position.",
  tags: ["org-structure"],
  request: jsonBody(z.object(tenureFields).openapi("TenureRecord")),
  responses: { ...commandResponses("Recorded."), 409: organisationViolations }
})

const correctAppointmentRoute = createRoute({
  method: "put",
  path: "/organisation/appointments/{appointmentId}",
  operationId: "correctAppointment",
  summary: "Corrects a mistaken tenure, keeping its identity.",
  description: "An annual tenure needs its year and last day.",
  tags: ["org-structure"],
  request: {
    params: z.object({ appointmentId: z.uuid() }),
    ...jsonBody(z.object(tenureFields).openapi("TenureCorrection"))
  },
  responses: { ...commandResponses("Corrected."), 409: organisationViolations }
})

/** A Group's history, and recording or correcting its Memberships and appointments. */
export const groupHistoryRouter = createOrganisationRouter()
  .openapi(getGroupHistoryRoute, async (c) => {
    const today = cskToday()
    const history = await getGroupHistory(c.var.services.database, c.req.valid("param").groupId, today)
    if (!history) return notFound(c)
    return c.json({ today, ...history, permissions: permissionsOf(c) }, 200)
  })
  .openapi(recordMembershipRoute, async (c) => {
    const { groupId } = c.req.valid("param")
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, (database) =>
      addDirectMembership(database, { ...input, groupId, endDate: lastDay ? dayAfter(lastDay) : undefined })
    )
  })
  .openapi(correctMembershipRoute, async (c) => {
    const { membershipId } = c.req.valid("param")
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, (database) =>
      correctDirectMembership(database, { ...input, membershipId, endDate: lastDay ? dayAfter(lastDay) : null })
    )
  })
  .openapi(recordAppointmentRoute, async (c) => {
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, (database) =>
      recordTenure(database, { ...input, endDate: lastDay ? dayAfter(lastDay) : undefined })
    )
  })
  .openapi(correctAppointmentRoute, async (c) => {
    const { appointmentId } = c.req.valid("param")
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, (database) =>
      correctTenure(database, { ...input, appointmentId, endDate: lastDay ? dayAfter(lastDay) : null })
    )
  })
