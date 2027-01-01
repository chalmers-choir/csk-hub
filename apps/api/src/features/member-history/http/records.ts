import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, createRouter, jsonBody, requireMember } from "@/core/http"
import {
  appointPosition,
  correctAppointment,
  correctDirectMembership,
  deleteAppointment,
  deleteDirectMembership
} from "@/features/org-structure"
import {
  day,
  dayAfter,
  organisationManager,
  organisationViolations,
  organisationYear,
  PositionCodeSchema,
  runCommand,
  userId,
  VoiceDivisionSchema,
  VoiceFamilySchema
} from "@/features/org-structure/http"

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

const correctMembershipRoute = createRoute({
  method: "put",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/memberships/{membershipId}",
  operationId: "correctMembership",
  summary: "Corrects a mistaken membership record, keeping its identity.",
  description: "A membership stays in its Group. Choirs and their Sections are corrected as placements.",
  tags: ["org-structure"],
  request: {
    params: z.object({ membershipId: z.uuid() }),
    ...jsonBody(z.object({ groupId: z.uuid(), ...membershipFields }).openapi("MembershipCorrection"))
  },
  responses: { ...commandResponses("Corrected."), 409: organisationViolations }
})

const recordAppointmentRoute = createRoute({
  method: "post",
  middleware: [requireMember, organisationManager] as const,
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
  middleware: [requireMember, organisationManager] as const,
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

const deleteMembershipRoute = createRoute({
  method: "delete",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/memberships/{membershipId}",
  operationId: "deleteMembership",
  summary: "Deletes a mistaken Membership, as if it never existed.",
  tags: ["org-structure"],
  request: { params: z.object({ membershipId: z.uuid() }) },
  responses: { ...commandResponses("Deleted."), 409: organisationViolations }
})

const deleteAppointmentRoute = createRoute({
  method: "delete",
  middleware: [requireMember, organisationManager] as const,
  path: "/organisation/appointments/{appointmentId}",
  operationId: "deleteAppointment",
  summary: "Deletes a mistaken tenure, as if it never existed.",
  tags: ["org-structure"],
  request: { params: z.object({ appointmentId: z.uuid() }) },
  responses: { ...commandResponses("Deleted."), 409: organisationViolations }
})

/** Memberships and tenures one at a time, from a member's history or a roster: recorded, corrected or deleted. */
export const recordsRouter = createRouter()
  .openapi(correctMembershipRoute, async (c) => {
    const { membershipId } = c.req.valid("param")
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, "correctMembership", (database) =>
      correctDirectMembership(database, { ...input, membershipId, endDate: lastDay ? dayAfter(lastDay) : null })
    )
  })
  .openapi(recordAppointmentRoute, async (c) => {
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, "recordAppointment", (database) =>
      appointPosition(database, { ...input, endDate: lastDay ? dayAfter(lastDay) : undefined })
    )
  })
  .openapi(correctAppointmentRoute, async (c) => {
    const { appointmentId } = c.req.valid("param")
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, "correctAppointment", (database) =>
      correctAppointment(database, { ...input, appointmentId, endDate: lastDay ? dayAfter(lastDay) : null })
    )
  })
  .openapi(deleteMembershipRoute, async (c) =>
    runCommand(c, "deleteMembership", (database) => deleteDirectMembership(database, c.req.valid("param")))
  )
  .openapi(deleteAppointmentRoute, async (c) =>
    runCommand(c, "deleteAppointment", (database) => deleteAppointment(database, c.req.valid("param")))
  )
