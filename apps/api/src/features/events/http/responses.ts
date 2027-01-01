import { LONG_TEXT_MAX_LENGTH, SHORT_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { ASSOCIATION_STATUS_VALUES, RSVP_ANSWER_VALUES } from "@csk-hub/shared/shared/enum-values"
import { createRoute, z } from "@hono/zod-openapi"
import {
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
import { getEventResponses } from "../read-models/responses/query"
import { eventsAccess, iso } from "./context"
import { respondToEvent } from "../responses"
import { commandFailures, eventIdParams } from "./schemas"

export const AnswerSchema = z.enum(RSVP_ANSWER_VALUES)

export const OwnResponseSchema = z.object({
  answer: AnswerSchema,
  comment: z.string().nullable(),
  absenceReasonId: z.string().nullable(),
  reasonText: z.string().nullable(),
  respondedAt: instant(),
  late: z.boolean()
})

const AssociationStatusSchema = z
  .enum(ASSOCIATION_STATUS_VALUES)
  .nullable()
  .openapi({ description: "The person's Association membership status today; null without one." })

export const EventResponsesSchema = z
  .object({
    counts: z.object({ Yes: z.int(), No: z.int(), Maybe: z.int() }),
    responses: z.array(
      z.object({
        userId: z.string().nullable().openapi({ description: "Null after Erasure." }),
        name: z.string().nullable(),
        answer: AnswerSchema,
        comment: z.string().nullable(),
        absenceReasonId: z.string().nullable(),
        reasonLabel: z.string().nullable(),
        reasonText: z.string().nullable(),
        respondedAt: instant(),
        late: z.boolean(),
        associationStatus: AssociationStatusSchema
      })
    ),
    allExpected: z.boolean().openapi({
      description:
        "Whether the organiser chose the membership statuses, so that everyone in the Audience is expected to answer. Otherwise nobody waits for Passive and Former members."
    }),
    notAnswered: z
      .array(z.object({ id: z.string(), name: z.string(), associationStatus: AssociationStatusSchema }))
      .openapi({ description: "Everyone in the Audience who has not answered, Passive and Former members included." })
  })
  .openapi("EventResponses")

const ResponseBodySchema = z
  .object({
    answer: AnswerSchema,
    comment: z.string().max(LONG_TEXT_MAX_LENGTH).optional(),
    absenceReasonId: z.uuid().optional().openapi({ description: "A preset reason; only with No." }),
    reasonText: z
      .string()
      .max(SHORT_TEXT_MAX_LENGTH)
      .optional()
      .openapi({ description: "The caller's own reason; only with No." })
  })
  .openapi("EventResponseInput")

const respondToEventRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/events/{eventId}/response",
  operationId: "respondToEvent",
  summary: "Records or replaces the caller's Response. Only the Event's Audience may answer, before it starts.",
  tags: ["events"],
  request: { params: eventIdParams, ...jsonBody(ResponseBodySchema) },
  responses: {
    200: jsonResponse(
      "Saved; `late` when given after the respond-by deadline.",
      z.object({ late: z.boolean() }).openapi("EventResponseSaved")
    ),
    ...commandFailures
  }
})

const getEventResponsesRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events/{eventId}/responses",
  operationId: "getEventResponses",
  summary: "Every Response to an Event, with comments and reasons, for those who manage it.",
  tags: ["events"],
  request: { params: eventIdParams },
  responses: {
    200: jsonResponse("The Event responses.", EventResponsesSchema),
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

/** The caller's Response to an Event and the protected attendance view. */
export const eventResponseRouter = createRouter()
  .openapi(respondToEventRoute, async (c) => {
    // Only active identity: the module itself refuses anyone outside the Audience.
    const result = await respondToEvent(c.var.services.database, {
      userId: c.var.actor.userId,
      eventId: c.req.valid("param").eventId,
      response: c.req.valid("json")
    })
    if (!result.success) return domainError(c, result.error)
    return c.json({ late: result.data.late }, 200)
  })
  .openapi(
    getEventResponsesRoute,
    async (c) => {
      const access = eventsAccess(c.var.services.database, c.var.actor)
      const view = await getEventResponses(access, { eventId: c.req.valid("param").eventId })
      if (!view) return notFound(c)
      return c.json(
        {
          ...view,
          responses: view.responses.map((response) => ({ ...response, respondedAt: iso(response.respondedAt) }))
        },
        200
      )
    },
    validationHook({ invalidParams: notFound })
  )
