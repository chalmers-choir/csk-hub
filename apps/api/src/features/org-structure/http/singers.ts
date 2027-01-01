import { createRoute, z } from "@hono/zod-openapi"
import { commandResponses, jsonBody } from "@/core/http"
import { changeVoice, leaveChoir, placeSinger } from "../singers"
import { createOrganisationRouter, dayAfter, runCommand, userId } from "./organisation"
import { day, organisationViolations, VoiceDivisionSchema } from "./schemas"

const endAppointments = z
  .boolean()
  .optional()
  .openapi({ description: "Also end the Positions that need the participation; set only after naming them." })

const choirParams = z.object({ choirId: z.uuid() })

const singerParams = choirParams.extend({ userId })

const placeSingerRoute = createRoute({
  method: "post",
  path: "/organisation/choirs/{choirId}/singers",
  operationId: "placeSinger",
  summary: "Places a singer in the Choir's Section that sings their Voice, joining the Choir if need be.",
  tags: ["org-structure"],
  request: {
    params: choirParams,
    ...jsonBody(z.object({ userId, voice: VoiceDivisionSchema, startDate: day() }).openapi("SingerPlacementInput"))
  },
  responses: { ...commandResponses("Placed."), 409: organisationViolations }
})

const changeSingerVoiceRoute = createRoute({
  method: "put",
  path: "/organisation/choirs/{choirId}/singers/{userId}/voice",
  operationId: "changeSingerVoice",
  summary: "Changes a singer's Voice in the Choir from a day, moving them to another Section if it sings it.",
  tags: ["org-structure"],
  request: {
    params: singerParams,
    ...jsonBody(
      z.object({ voice: VoiceDivisionSchema, startDate: day(), endAppointments }).openapi("SingerVoiceChange")
    )
  },
  responses: { ...commandResponses("Changed."), 409: organisationViolations }
})

const leaveChoirRoute = createRoute({
  method: "post",
  path: "/organisation/choirs/{choirId}/singers/{userId}/leave",
  operationId: "leaveChoir",
  summary: "Ends a singer's place in the Choir and its Section after their last day.",
  tags: ["org-structure"],
  request: {
    params: singerParams,
    ...jsonBody(
      z.object({ lastDay: day().openapi({ description: "Inclusive." }), endAppointments }).openapi("ChoirDeparture")
    )
  },
  responses: { ...commandResponses("Left."), 409: organisationViolations }
})

/** A singer's way through a Choir: joining it with a Voice, changing Voice, and leaving. */
export const singersRouter = createOrganisationRouter()
  .openapi(placeSingerRoute, async (c) => {
    const { choirId } = c.req.valid("param")
    const input = c.req.valid("json")
    return runCommand(c, "placeSinger", (database) => placeSinger(database, { ...input, choirId }))
  })
  .openapi(changeSingerVoiceRoute, async (c) => {
    const { choirId, userId } = c.req.valid("param")
    const { voice, startDate, endAppointments } = c.req.valid("json")
    return runCommand(c, "changeSingerVoice", (database) =>
      changeVoice(database, { userId, choirId, voice, date: startDate, endAppointments: endAppointments === true })
    )
  })
  .openapi(leaveChoirRoute, async (c) => {
    const { choirId, userId } = c.req.valid("param")
    const { lastDay, endAppointments } = c.req.valid("json")
    return runCommand(c, "leaveChoir", (database) =>
      leaveChoir(database, {
        userId,
        choirId,
        endDate: dayAfter(lastDay),
        endAppointments: endAppointments === true
      })
    )
  })
