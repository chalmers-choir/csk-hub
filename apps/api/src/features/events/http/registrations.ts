import { locales } from "@csk-hub/shared/core/i18n/locales"
import {
  LONG_TEXT_MAX_LENGTH,
  MAX_QUESTION_OPTIONS,
  MAX_REGISTRATION_QUESTIONS
} from "@csk-hub/shared/features/events/limits"
import { createRoute, z } from "@hono/zod-openapi"
import {
  commandResponses,
  createRouter,
  domainError,
  errorResponses,
  instant,
  jsonBody,
  jsonResponse,
  notFound,
  requireMember,
  validationHook
} from "@/core/http"
import { withEventPermission } from "../access"
import { registrationsCsv } from "../read-models/registrations/csv"
import { type EventRegistrationsView, getEventRegistrations } from "../read-models/registrations/query"
import {
  promoteRegistration,
  removeRegistration,
  saveRegistration,
  withdrawRegistration
} from "../registrations/commands"
import { eventChanged, eventsAccess, iso } from "./context"
import {
  commandFailures,
  eventIdParams,
  RegistrationAnswerSchema,
  RegistrationQuestionSchema,
  RegistrationStatusSchema,
  violations
} from "./schemas"

const RegistrationBodySchema = z
  .object({
    answers: z
      .array(
        z.object({
          questionId: z.uuid(),
          text: z.string().max(LONG_TEXT_MAX_LENGTH).optional().openapi({ description: "For a Text question." }),
          checked: z.boolean().optional().openapi({ description: "For a Checkbox question." }),
          optionIds: z
            .array(z.uuid())
            .max(MAX_QUESTION_OPTIONS)
            .optional()
            .openapi({ description: "For a choice question: one for SingleChoice." })
        })
      )
      .max(MAX_REGISTRATION_QUESTIONS)
  })
  .openapi("EventRegistrationInput")

const RosterEntrySchema = z.object({
  id: z.string(),
  userId: z.string().nullable().openapi({ description: "Null after Erasure." }),
  name: z.string().nullable(),
  status: RegistrationStatusSchema,
  queuePosition: z.int().nullable().openapi({ description: "Current eligible place in the queue; null otherwise." }),
  registeredAt: instant().openapi({ description: "The place in the queue: when they signed up or rejoined." }),
  withdrawnAt: instant().nullable(),
  withdrawnAfterDeadline: z.boolean().openapi({ description: "Measured against the current deadline." }),
  answers: z.array(RegistrationAnswerSchema)
})

const EventRegistrationsSchema = z
  .object({
    title: z.string(),
    capacity: z.int().nullable(),
    respondBy: instant().nullable(),
    signUpsOpen: z.boolean(),
    canPromote: z.boolean().openapi({ description: "There is room and someone waits; UI hint only." }),
    canRemove: z.boolean().openapi({ description: "People can still be taken off; UI hint only." }),
    questions: z.array(RegistrationQuestionSchema),
    confirmed: z.array(RosterEntrySchema),
    waitlisted: z.array(RosterEntrySchema).openapi({
      description: "Sign-up order; entries no longer eligible keep their answers but have no queue position."
    }),
    withdrawn: z.array(RosterEntrySchema)
  })
  .openapi("EventRegistrations")

const registrationParams = eventIdParams.extend({ registrationId: z.uuid() })

const saveRegistrationRoute = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/events/{eventId}/registration",
  operationId: "saveRegistration",
  summary: "Signs the caller up, or saves their answers. A full Event puts a new sign-up on the waitlist.",
  description:
    "Whoever can see the Event as a member, while Registration is open: until the deadline, or the start without one. Rejoining after withdrawing joins the back of the queue.",
  tags: ["events"],
  request: { params: eventIdParams, ...jsonBody(RegistrationBodySchema) },
  responses: {
    200: jsonResponse("Saved.", z.object({ status: RegistrationStatusSchema }).openapi("EventRegistrationSaved")),
    ...commandFailures
  }
})

const withdrawRegistrationRoute = createRoute({
  method: "delete",
  middleware: requireMember,
  path: "/events/{eventId}/registration",
  operationId: "withdrawRegistration",
  summary: "Gives up the caller's place or leaves the waitlist, until the Event starts.",
  tags: ["events"],
  request: { params: eventIdParams },
  responses: { ...commandResponses("Withdrawn."), 409: violations }
})

const getEventRegistrationsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events/{eventId}/registrations",
  operationId: "getEventRegistrations",
  summary: "The roster with every answer, for the Event's managers.",
  description: "404 for an Event the caller may not manage, as for a missing one.",
  tags: ["events"],
  request: { params: eventIdParams },
  responses: {
    200: jsonResponse("The roster.", EventRegistrationsSchema),
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

const exportEventRegistrationsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events/{eventId}/registrations/export",
  operationId: "exportEventRegistrations",
  summary: "The confirmed Registrations as CSV: the name and one column per question.",
  description: "404 for an Event the caller may not manage, as for a missing one.",
  tags: ["events"],
  request: {
    params: eventIdParams,
    query: z.object({ locale: z.enum(locales).default("sv").openapi({ description: "For the fixed headings." }) })
  },
  responses: {
    200: { description: "The CSV file.", content: { "text/csv": { schema: z.string() } } },
    400: errorResponses[400],
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

const promoteRegistrationRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/events/{eventId}/registrations/{registrationId}/promote",
  operationId: "promoteRegistration",
  summary: "Confirms the first in line when there is room. Promoting someone already confirmed changes nothing.",
  tags: ["events"],
  request: { params: registrationParams },
  responses: { ...commandResponses("Promoted."), 409: violations }
})

const removeRegistrationRoute = createRoute({
  method: "delete",
  middleware: requireMember,
  path: "/events/{eventId}/registrations/{registrationId}",
  operationId: "removeRegistration",
  summary: "Takes someone off the Event or its waitlist and tells them, for the Event's managers, until it starts.",
  tags: ["events"],
  request: { params: registrationParams },
  responses: { ...commandResponses("Removed."), 409: violations }
})

function rosterEntry(entry: EventRegistrationsView["confirmed"][number]) {
  return { ...entry, registeredAt: iso(entry.registeredAt), withdrawnAt: entry.withdrawnAt && iso(entry.withdrawnAt) }
}

/** The caller's own Registration, and the roster for the Event's managers. */
export const eventRegistrationRouter = createRouter()
  .openapi(saveRegistrationRoute, async (c) => {
    // Only active identity: the module itself refuses anyone outside the Audience.
    const result = await saveRegistration(eventsAccess(c.var.services.database, c.var.actor), {
      eventId: c.req.valid("param").eventId,
      answers: c.req.valid("json").answers
    })
    if (!result.success) return domainError(c, result.error)
    c.var.services.scheduleDelivery()
    return c.json({ status: result.data.status }, 200)
  })
  .openapi(withdrawRegistrationRoute, async (c) => {
    const result = await withdrawRegistration(eventsAccess(c.var.services.database, c.var.actor), {
      eventId: c.req.valid("param").eventId
    })
    return eventChanged(c, result)
  })
  .openapi(
    getEventRegistrationsRoute,
    async (c) => {
      const access = eventsAccess(c.var.services.database, c.var.actor)
      const view = await getEventRegistrations(access, { eventId: c.req.valid("param").eventId })
      if (!view) return notFound(c)
      return c.json(
        {
          ...view,
          respondBy: view.respondBy && iso(view.respondBy),
          confirmed: view.confirmed.map(rosterEntry),
          waitlisted: view.waitlisted.map(rosterEntry),
          withdrawn: view.withdrawn.map(rosterEntry)
        },
        200
      )
    },
    validationHook({ invalidParams: notFound })
  )
  .openapi(
    exportEventRegistrationsRoute,
    async (c) => {
      const access = eventsAccess(c.var.services.database, c.var.actor)
      const view = await getEventRegistrations(access, { eventId: c.req.valid("param").eventId })
      if (!view) return notFound(c)
      const filename = `${view.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "registrations"}.csv`
      return c.body(registrationsCsv(view, c.req.valid("query").locale), 200, {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
      })
    },
    validationHook({ invalidParams: notFound })
  )
  .openapi(removeRegistrationRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const { eventId, registrationId } = c.req.valid("param")
    const result = await withEventPermission(access, { action: "event.update", eventId }, (database) =>
      removeRegistration(database, { eventId, registrationId })
    )
    return eventChanged(c, result)
  })
  .openapi(promoteRegistrationRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const { eventId, registrationId } = c.req.valid("param")
    const result = await withEventPermission(access, { action: "event.update", eventId }, (database) =>
      promoteRegistration(database, { eventId, registrationId })
    )
    return eventChanged(c, result)
  })
