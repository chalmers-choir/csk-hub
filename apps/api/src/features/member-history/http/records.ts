import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, jsonBody } from "@/core/http"
import { appointPosition, correctAppointment } from "../appointments"
import { correctDirectMembership } from "../direct-membership"
import { createOrganisationRouter, dayAfter, organisationYear, runCommand, userId } from "./organisation"
import { day, organisationViolations, PositionCodeSchema, VoiceDivisionSchema, VoiceFamilySchema } from "./schemas"

/* Recording or correcting past, present and planned participation. */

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

/** Recording and correcting Memberships and appointments, from a member's history or a roster. */
export const historyRouter = createOrganisationRouter()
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
      appointPosition(database, { ...input, endDate: lastDay ? dayAfter(lastDay) : undefined })
    )
  })
  .openapi(correctAppointmentRoute, async (c) => {
    const { appointmentId } = c.req.valid("param")
    const { lastDay, ...input } = c.req.valid("json")
    return runCommand(c, (database) =>
      correctAppointment(database, { ...input, appointmentId, endDate: lastDay ? dayAfter(lastDay) : null })
    )
  })
