import { audienceMembershipSchema, visibilitySchema } from "@csk-hub/shared/shared/visibility"
import { createRoute, z } from "@hono/zod-openapi"
import type { Context } from "hono"
import {
  commandResponses,
  createRouter,
  domainError,
  errorResponses,
  jsonBody,
  jsonResponse,
  notFound,
  requireMember,
  validationFailure,
  validationHook,
  zodIssues
} from "@/core/http"
import { GroupLabelSchema } from "@/features/org-structure"
import { withEventPermission } from "../access"
import { createEvent, updateEvent } from "../events"
import { getEventEditor, getEventFormOptions } from "../read-models/editor/query"
import { eventChanged, eventsAccess } from "./context"
import { EventFormBodySchema, eventFormSchema } from "./event-input"
import {
  commandFailures,
  eventIdParams,
  EventStatusSchema,
  EventTypeSchema,
  NullableEventDocumentSchema,
  ParticipationModeSchema,
  PastGroupTypeSchema,
  RegistrationQuestionSchema,
  violations,
  VoiceCapabilitySchema
} from "./schemas"

const FormOptionsSchema = z
  .object({
    locations: z.array(z.object({ id: z.string(), name: z.string(), active: z.boolean() })),
    groups: z
      .array(z.object({ id: z.string(), active: z.boolean(), label: GroupLabelSchema }))
      .openapi({ description: "Every Group the form may name, unsorted: clients sort by their own label." }),
    pastGroupTypes: z
      .array(PastGroupTypeSchema)
      .openapi({ description: "The types whose past committees the Event may be for all at once." }),
    organiserGroupIds: z
      .array(z.string())
      .openapi({ description: "The Groups offered as the Organiser group of an everyday Event." }),
    audiencesByOrganiser: z.record(z.string(), z.array(z.string())).openapi({
      description: 'The Groups an everyday Event may be for under each Organiser group, and under `""` for the caller.'
    }),
    officialOrganiserGroupIds: z
      .object({
        Concert: z.array(z.string()),
        Gig: z.array(z.string()),
        Körmöte: z.array(z.string()),
        Social: z.array(z.string()),
        Rehearsal: z.array(z.string()),
        Rephelg: z.array(z.string())
      })
      .openapi({ description: "The Groups offered for each official type. A Rehearsal is one for a whole Choir." }),
    users: z
      .array(z.object({ id: z.string(), name: z.string(), email: z.string().nullable() }))
      .openapi({ description: "Emails only for Admins; null for everyone else." })
  })
  .openapi("EventFormOptions", { description: "Presentation only; every write validates its choices again." })

const FormValuesSchema = z
  .object({
    type: EventTypeSchema,
    title: z.string(),
    description: NullableEventDocumentSchema,
    allDay: z.boolean(),
    startsAt: z.string(),
    endsAt: z.string(),
    firstDay: z.string(),
    lastDay: z.string(),
    callTime: z.string(),
    respondBy: z.string(),
    participationMode: ParticipationModeSchema,
    locationId: z.string(),
    locationText: z.string(),
    organiserGroupId: z.string(),
    leaderUserId: z.string(),
    responsibleUserId: z.string(),
    contactName: z.string(),
    contactDetails: z.string(),
    costInfo: z.string(),
    targets: z.array(
      z.object({
        groupId: z.string(),
        voiceCapability: VoiceCapabilitySchema.or(z.literal("")),
        pastGroupType: PastGroupTypeSchema.or(z.literal("")),
        includesSitting: z.boolean()
      })
    ),
    audienceAll: z.boolean().openapi({ description: "For everyone in CSK, and so without targets." }),
    audienceMembership: audienceMembershipSchema,
    visibility: visibilitySchema,
    details: z.array(z.object({ label: z.string(), value: z.string() })),
    registrationCapacity: z.string().openapi({ description: "Blank for no limit." }),
    questions: z.array(RegistrationQuestionSchema)
  })
  .openapi("EventFormValues", {
    description:
      "The stored Event in the form's terms: Stockholm wall-clock times, calendar dates, blanks as empty strings."
  })

const EventEditorSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    status: EventStatusSchema,
    creator: z
      .object({ userId: z.string(), name: z.string() })
      .nullable()
      .openapi({ description: "Organises the Event when no Group does. Null once erased." }),
    values: FormValuesSchema,
    options: FormOptionsSchema,
    impact: z
      .object({ responses: z.int(), registrations: z.int(), attendance: z.int() })
      .openapi({ description: "What deleting the Event removes with it." })
  })
  .openapi("EventEditor")

/** The Event form as the module's input, or the 400 explaining why there is none. */
function readForm(c: Context, body: z.infer<typeof EventFormBodySchema>) {
  const parsed = eventFormSchema.safeParse(body)
  if (parsed.success) return { input: parsed.data }
  return { failure: validationFailure(c, zodIssues(parsed.error)) }
}

const getEventFormOptionsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events/form-options",
  operationId: "getEventFormOptions",
  summary: "What the new Event form may choose from.",
  tags: ["events"],
  responses: {
    200: jsonResponse("The options.", FormOptionsSchema),
    401: errorResponses[401]
  }
})

const createEventRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/events",
  operationId: "createEvent",
  summary:
    "Creates a Draft Event, organised by a Group the caller may organise for (any, for Admins), or by the caller.",
  tags: ["events"],
  request: jsonBody(EventFormBodySchema),
  responses: {
    201: jsonResponse("The new Event.", z.object({ id: z.string() }).openapi("CreatedEvent")),
    ...commandFailures
  }
})

const getEventEditorRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events/{eventId}/editor",
  operationId: "getEventEditor",
  summary: "An Event as its managers edit it, with the form's options and what deleting it would remove.",
  description: "404 for an Event the caller may not manage, as for a missing one.",
  tags: ["events"],
  request: { params: eventIdParams },
  responses: {
    200: jsonResponse("The Event.", EventEditorSchema),
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

const updateEventRoute = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/events/{eventId}",
  operationId: "updateEvent",
  summary: "Saves the whole Event form as one change. The status is untouched.",
  description: "The caller must manage the Event both as it is and as it would be after the change.",
  tags: ["events"],
  request: { params: eventIdParams, ...jsonBody(EventFormBodySchema) },
  responses: { ...commandResponses("Saved."), 409: violations }
})

/** The Event form: what it chooses from, the Event it opens with, and saving it. */
export const eventFormRouter = createRouter()
  .openapi(getEventFormOptionsRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    return c.json(await getEventFormOptions(access), 200)
  })
  .openapi(createEventRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const { input, failure } = readForm(c, c.req.valid("json"))
    if (failure) return failure
    const result = await withEventPermission(
      access,
      {
        action: "event.create",
        eventId: null,
        proposed: {
          organiserGroupId: input.organiserGroupId ?? null,
          type: input.type,
          audienceAll: input.audienceAll,
          targets: input.targets ?? []
        }
      },
      (database, actorId) => createEvent(database, { ...input, createdBy: actorId, storage: c.var.services.storage })
    )
    if (!result.success) return domainError(c, result.error)
    return c.json({ id: result.data.id }, 201)
  })
  .openapi(
    getEventEditorRoute,
    async (c) => {
      const access = eventsAccess(c.var.services.database, c.var.actor)
      const { eventId } = c.req.valid("param")
      const editor = await getEventEditor(access, eventId)
      if (!editor) return notFound(c)
      return c.json(
        {
          ...editor,
          values: {
            ...editor.values,
            targets: editor.values.targets.map((target) => ({
              ...target,
              voiceCapability: target.voiceCapability ?? "",
              pastGroupType: target.pastGroupType ?? "",
              includesSitting: target.includesSitting ?? false
            }))
          }
        },
        200
      )
    },
    validationHook({ invalidParams: notFound })
  )
  .openapi(updateEventRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const { eventId } = c.req.valid("param")
    const { input, failure } = readForm(c, c.req.valid("json"))
    if (failure) return failure
    const proposed = {
      organiserGroupId: input.organiserGroupId ?? null,
      type: input.type,
      visibility: input.visibility,
      audienceAll: input.audienceAll,
      targets: input.targets ?? []
    }
    const result = await withEventPermission(
      access,
      { action: "event.update", eventId, proposed },
      (database, actorId) => updateEvent(database, { ...input, eventId, actorId, storage: c.var.services.storage })
    )
    return eventChanged(c, result)
  })
