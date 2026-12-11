import { REHEARSAL_KINDS } from "@csk-hub/shared/features/events/model"
import { $, createRoute, type RouteHandler, z } from "@hono/zod-openapi"
import {
  createRouter,
  errorResponses,
  instant,
  jsonResponse,
  type MemberEnv,
  notFound,
  requireMember
} from "@/core/http"
import { NullableGroupLabelSchema } from "@/features/org-structure"
import { getEventManagementCapabilities } from "../access"
import { getCurrentEventPage, listCurrentUpcomingEvents } from "../calendar/query"
import { eventsAccess, iso, permissionsOf } from "./context"
import { AnswerSchema, OwnResponseSchema } from "./responses"
import {
  EventTypeSchema,
  eventIdParams,
  ManagementCapabilitiesSchema,
  NullableEventDocumentSchema,
  ParticipationModeSchema,
  RegistrationAnswerSchema,
  RegistrationQuestionSchema,
  RegistrationStatusSchema,
  TargetSchema
} from "./schemas"

const RehearsalKindSchema = z.enum(REHEARSAL_KINDS)

const UpcomingEventSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    type: EventTypeSchema,
    rehearsalKind: RehearsalKindSchema.nullable().openapi({ description: "Set exactly on a Rehearsal." }),
    status: z.enum(["Published", "Cancelled"]),
    startsAt: instant(),
    endsAt: instant(),
    allDay: z.boolean(),
    location: z
      .string()
      .nullable()
      .openapi({ description: "The Event's own location text when set, otherwise its Location's name." }),
    response: z
      .object({ answer: AnswerSchema.nullable(), respondBy: instant().nullable() })
      .nullable()
      .openapi({ description: "Set exactly on a Published Event that collects Responses; `answer` is the caller's." })
  })
  .openapi("UpcomingEvent")

const UpcomingEventsSchema = z
  .object({ items: z.array(UpcomingEventSchema), permissions: ManagementCapabilitiesSchema })
  .openapi("UpcomingEvents", { description: "Soonest first; an Event stays upcoming until it has ended." })

const EventPageSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    type: EventTypeSchema,
    rehearsalKind: RehearsalKindSchema.nullable(),
    status: z.enum(["Published", "Cancelled"]),
    description: NullableEventDocumentSchema,
    startsAt: instant(),
    endsAt: instant(),
    allDay: z.boolean(),
    callTime: instant().nullable(),
    locationText: z.string().nullable(),
    location: z.object({ name: z.string(), address: z.string().nullable(), mapUrl: z.string().nullable() }).nullable(),
    organiserGroup: NullableGroupLabelSchema,
    details: z.array(z.object({ label: z.string(), value: z.string() })),
    leaderName: z.string().nullable(),
    responsibleName: z.string().nullable(),
    costInfo: z.string().nullable(),
    targets: z.array(TargetSchema).openapi({ description: "Unsorted; empty means everyone in CSK." }),
    permissions: z
      .object({
        manage: z.boolean().openapi({ description: "May open the Event's management page." }),
        respond: z.boolean().openapi({ description: "In the Audience of a Published Event that has not started." })
      })
      .openapi({ description: "UI hints; every operation checks again." }),
    responses: z
      .object({
        mode: ParticipationModeSchema,
        respondBy: instant().nullable(),
        own: OwnResponseSchema.nullable(),
        reasons: z.array(z.object({ id: z.string(), label: z.string() })).openapi({
          description: "The Absence reasons the caller may pick: the active ones and the one they already gave."
        }),
        summary: z
          .object({
            byAnswer: z.object({ Yes: z.array(z.string()), No: z.array(z.string()), Maybe: z.array(z.string()) }),
            notAnswered: z.int()
          })
          .nullable()
          .openapi({ description: "Names per answer; null on a Rehearsal for those who do not manage it." })
      })
      .nullable()
      .openapi({
        description: "Null when the Event collects no Responses. Never carries others' comments or reasons."
      }),
    registration: z
      .object({
        respondBy: instant()
          .nullable()
          .openapi({ description: "Sign-ups and answer edits close then, or at the start." }),
        capacity: z.int().nullable().openapi({ description: "Null for no limit." }),
        placesLeft: z.int().nullable(),
        waitlisted: z.int(),
        canRegister: z
          .boolean()
          .openapi({ description: "May sign up or edit their answers: in the Audience while Registration is open." }),
        canWithdraw: z.boolean(),
        questions: z.array(RegistrationQuestionSchema),
        own: z
          .object({
            status: RegistrationStatusSchema,
            registeredAt: instant(),
            withdrawnAt: instant().nullable(),
            queuePosition: z.int().nullable().openapi({ description: "From 1, while Waitlisted." }),
            answers: z.array(RegistrationAnswerSchema)
          })
          .nullable()
      })
      .nullable()
      .openapi({ description: "Null unless the Event is in Registration mode. Never carries anyone else's answers." })
  })
  .openapi("EventPage", {
    description: "An Event as its Audience reads it. A Gig's external contact is never part of it."
  })

function isoOrNull(date: Date | null) {
  return date ? date.toISOString() : null
}

const listUpcomingEventsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events",
  operationId: "listUpcomingEvents",
  summary: "The caller's upcoming Events: Published and Cancelled ones in their Audience, never a Draft.",
  tags: ["events"],
  responses: { 200: jsonResponse("The caller's calendar.", UpcomingEventsSchema), 401: errorResponses[401] }
})

const getEventPageRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events/{eventId}",
  operationId: "getEventPage",
  summary: "An Event as its Audience reads it, with the caller's own Response.",
  description:
    "A Draft, and any Event outside the caller's Audience unless they are an Admin or manage it, is 404 like a missing one.",
  tags: ["events"],
  request: { params: eventIdParams },
  responses: {
    200: jsonResponse("The Event.", EventPageSchema),
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

const getEventPage: RouteHandler<typeof getEventPageRoute, MemberEnv> = async (c) => {
  const access = eventsAccess(c.var.services.database, c.var.actor)
  const page = await getCurrentEventPage(access, { eventId: c.req.valid("param").eventId, now: new Date() })
  if (!page) return notFound(c)
  const { canManage, responses, registration, ...rest } = page
  return c.json(
    {
      ...rest,
      startsAt: iso(page.startsAt),
      endsAt: iso(page.endsAt),
      callTime: isoOrNull(page.callTime),
      permissions: { manage: canManage, respond: responses?.canRespond ?? false },
      responses: responses && {
        mode: responses.mode,
        respondBy: isoOrNull(responses.respondBy),
        own: responses.own && { ...responses.own, respondedAt: iso(responses.own.respondedAt) },
        reasons: responses.reasons,
        summary: responses.summary
      },
      registration: registration && {
        ...registration,
        respondBy: isoOrNull(registration.respondBy),
        own: registration.own && {
          ...registration.own,
          registeredAt: iso(registration.own.registeredAt),
          withdrawnAt: isoOrNull(registration.own.withdrawnAt)
        }
      }
    },
    200
  )
}

/**
 * The caller's calendar and an Event's page. A malformed Event id is 404 like a missing Event.
 * `/events/{eventId}` would also match `/events/managed` and the other fixed paths, so the
 * feature mounts this router after theirs.
 */
export const calendarRouter = $(
  createRouter({ invalidParams: notFound })
    .openapi(listUpcomingEventsRoute, async (c) => {
      const access = eventsAccess(c.var.services.database, c.var.actor)
      const [{ events }, capabilities] = await Promise.all([
        listCurrentUpcomingEvents(access, new Date()),
        getEventManagementCapabilities(access)
      ])
      return c.json(
        {
          items: events.map((item) => ({
            ...item,
            startsAt: iso(item.startsAt),
            endsAt: iso(item.endsAt),
            response: item.response && { answer: item.response.answer, respondBy: isoOrNull(item.response.respondBy) }
          })),
          permissions: permissionsOf(capabilities)
        },
        200
      )
    })
    .openapi(getEventPageRoute, getEventPage)
)
