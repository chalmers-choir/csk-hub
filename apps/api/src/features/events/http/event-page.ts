import { audienceMembershipSchema } from "@csk-hub/shared/shared/visibility"
import { VOICES } from "@csk-hub/shared/shared/enum-values"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, instant, jsonResponse, notFound, requireMember } from "@/core/http"
import { NullableGroupLabelSchema } from "@/features/org-structure"
import { getCurrentEventPage } from "../calendar/event-page"
import { AttendanceStatusSchema } from "./attendance"
import { eventsAccess, iso, isoOrNull } from "./context"
import { OwnResponseSchema } from "./responses"
import {
  eventIdParams,
  EventTypeSchema,
  NullableEventDocumentSchema,
  ParticipationModeSchema,
  RehearsalKindSchema,
  RegistrationQuestionSchema,
  RegistrationAnswerSchema,
  RegistrationStatusSchema,
  TargetSchema
} from "./schemas"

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
    organiserName: z.string().nullable().openapi({ description: "The member who organises it, in place of a Group." }),
    details: z.array(z.object({ label: z.string(), value: z.string() })),
    leaderName: z.string().nullable(),
    responsibleName: z.string().nullable(),
    costInfo: z.string().nullable(),
    audienceMembership: audienceMembershipSchema,
    audienceAll: z.boolean().openapi({ description: "For everyone in CSK, and so without targets." }),
    targets: z.array(TargetSchema).openapi({ description: "Who the Event is for, unsorted." }),
    permissions: z
      .object({
        manage: z.boolean().openapi({ description: "May open the Event's management page." }),
        viewResponses: z.boolean().openapi({ description: "May open the managing Event responses view." }),
        respond: z
          .boolean()
          .openapi({ description: "May answer: the Event is open to the caller, is Published and has not started." })
      })
      .openapi({ description: "UI hints; every operation checks again." }),
    attendance: z
      .object({
        own: z.object({ status: AttendanceStatusSchema, selfReported: z.boolean() }).nullable(),
        canSelfReport: z.boolean(),
        canManage: z.boolean()
      })
      .nullable()
      .openapi({
        description: "Only the caller’s own actual attendance and their independently enforced permissions."
      }),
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
            groupByVoice: z.boolean(),
            attending: z.array(z.object({ name: z.string(), voice: z.enum(VOICES).nullable() }))
          })
          .nullable()
          .openapi({
            description:
              "Attending names and, for a whole-choir rehearsal, their voice on the event date. Null on a Rehearsal the caller may see but that is for others."
          })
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
        canRegister: z.boolean().openapi({
          description: "May sign up or edit their answers: the Event is open to the caller and so is Registration."
        }),
        canWithdraw: z.boolean(),
        questions: z.array(RegistrationQuestionSchema),
        own: z
          .object({
            status: RegistrationStatusSchema,
            registeredAt: instant(),
            withdrawnAt: instant().nullable(),
            queuePosition: z.int().nullable().openapi({ description: "From 1, while eligible and Waitlisted." }),
            answers: z.array(RegistrationAnswerSchema)
          })
          .nullable(),
        prefilled: z.array(RegistrationAnswerSchema).openapi({
          description:
            "The caller's answers from their last sign-up, to start a new one from. Not saved for this Event."
        })
      })
      .nullable()
      .openapi({ description: "Null unless the Event is in Registration mode. Never carries anyone else's answers." })
  })
  .openapi("EventPage", {
    description: "An Event as its Audience reads it. A Gig's external contact is never part of it."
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

/** An Event's page. A malformed id is 404, like a missing Event. */
export const eventPageRouter = createRouter({ invalidParams: notFound }).openapi(getEventPageRoute, async (c) => {
  const access = eventsAccess(c.var.services.database, c.var.actor)
  const page = await getCurrentEventPage(access, { eventId: c.req.valid("param").eventId, now: new Date() })
  if (!page) return notFound(c)
  const { canManage, canViewResponses, responses, registration, ...rest } = page
  return c.json(
    {
      ...rest,
      startsAt: iso(page.startsAt),
      endsAt: iso(page.endsAt),
      callTime: isoOrNull(page.callTime),
      permissions: { manage: canManage, viewResponses: canViewResponses, respond: responses?.canRespond ?? false },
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
})
