import { stockholmToday } from "@csk-hub/shared/core/dates"
import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, jsonBody } from "@/core/http"
import { cancelPreparedAppointment, endAppointment } from "../appointments"
import { lockAppointment } from "../lookup"
import { fillPosition } from "../roster-commands"
import {
  createOrganisationRouter,
  dayAfter,
  type GigScope,
  gigGroupManager,
  organisationYear,
  runCommand,
  userId,
  withGigManagement
} from "./organisation"
import { day, organisationViolations, PositionCodeSchema } from "./schemas"

const fillPositionRoute = createRoute({
  middleware: gigGroupManager,
  method: "post",
  path: "/organisation/positions",
  operationId: "fillPosition",
  summary: "Gives a Position a holder from a day, replacing whoever holds it then.",
  description:
    "An annual Position is named by its year, the first one filled in the current or next year sets up that year. Others name their Choir, Section or gig group.",
  tags: ["org-structure"],
  request: {
    ...jsonBody(
      z
        .object({
          userId,
          positionCode: PositionCodeSchema,
          contextGroupId: z.uuid().optional(),
          organisationYear: organisationYear.optional(),
          replaces: z
            .uuid()
            .optional()
            .openapi({ description: "The appointment being swapped out; a swap without it is refused." }),
          startDate: day(),
          lastDay: day()
            .optional()
            .openapi({ description: "Inclusive. Without it the tenure runs to the next holder or the year's end." })
        })
        .openapi("PositionFill")
    )
  },
  responses: { ...commandResponses("Filled."), 409: organisationViolations }
})

const endAppointmentRoute = createRoute({
  middleware: gigGroupManager,
  method: "post",
  path: "/organisation/appointments/{appointmentId}/end",
  operationId: "endAppointment",
  summary: "Leaves a Position vacant after a holder's last day, or removes a holder who has not begun.",
  tags: ["org-structure"],
  request: {
    params: z.object({ appointmentId: z.uuid() }),
    ...jsonBody(
      z
        .object({
          lastDay: day()
            .optional()
            .openapi({ description: "Inclusive. Without it, removes a holder who has not begun before today." })
        })
        .openapi("AppointmentEnd")
    )
  },
  responses: { ...commandResponses("Ended."), 409: organisationViolations }
})

/** A gig coordinator chooses only the Gigledare of a gig group. Any other Position takes the whole organisation. */
function requirePositionAuthority(
  scope: GigScope,
  position: { positionCode: PositionCode; contextGroupId?: string; organisationYear?: number | null } | undefined
) {
  const isGigLeader = position?.positionCode === PositionCode.GigLeader && !position.organisationYear
  if (!isGigLeader) scope.access.requirePermission({ action: "org.manage" })
  scope.requireGigGroup(position?.contextGroupId)
}

/** Filling and vacating Positions. */
export const positionsRouter = createOrganisationRouter()
  .openapi(fillPositionRoute, async (c) => {
    const { lastDay, ...input } = c.req.valid("json")
    return withGigManagement(c, (tx, scope) => {
      requirePositionAuthority(scope, input)
      return runCommand(
        c,
        "fillPosition",
        (database) => fillPosition(database, { ...input, endDate: lastDay ? dayAfter(lastDay) : undefined }),
        tx
      )
    })
  })
  .openapi(endAppointmentRoute, async (c) => {
    const { appointmentId } = c.req.valid("param")
    const { lastDay } = c.req.valid("json")
    return withGigManagement(c, async (tx, scope) => {
      if (!scope.access.can({ action: "org.manage" })) {
        const appointment = await lockAppointment(tx, appointmentId)
        requirePositionAuthority(scope, appointment)
      }
      return runCommand(
        c,
        "endAppointment",
        (database) =>
          lastDay
            ? endAppointment(database, { appointmentId, endDate: dayAfter(lastDay) })
            : cancelPreparedAppointment(database, { appointmentId, today: stockholmToday() }),
        tx
      )
    })
  })
