import { audienceMembershipSchema, visibilitySchema } from "@csk-hub/shared/shared/visibility"
import { isIsoDate, isLocalDateTime, stockholmInstant } from "@csk-hub/shared/core/dates"
import {
  DETAIL_LABEL_MAX_LENGTH,
  LONG_TEXT_MAX_LENGTH,
  MAX_QUESTION_OPTIONS,
  MAX_REGISTRATION_CAPACITY,
  MAX_REGISTRATION_QUESTIONS,
  SHORT_TEXT_MAX_LENGTH,
  TITLE_MAX_LENGTH
} from "@csk-hub/shared/features/events/limits"
import {
  EVENT_TYPES,
  type EventType,
  PARTICIPATION_MODES,
  type ParticipationMode
} from "@csk-hub/shared/features/events/model"
import { z } from "@hono/zod-openapi"
import type { EventInput } from "../events"
import {
  EventTypeSchema,
  NullableEventDocumentSchema,
  ParticipationModeSchema,
  PastGroupTypeSchema,
  VoiceCapabilitySchema,
  RegistrationQuestionKindSchema,
  RegistrationQuestionTopicSchema,
  VoiceFamilySchema
} from "./schemas"

const savedQuestionId = z.uuid().optional().openapi({ description: "A saved question's id; none for a new one." })

const RegistrationFormBodySchema = z
  .object({
    capacity: z
      .int()
      .min(1)
      .max(MAX_REGISTRATION_CAPACITY)
      .optional()
      .openapi({ description: "The most confirmed places; none for no limit." }),
    questions: z
      .array(
        z.union([
          z.object({
            id: savedQuestionId,
            topic: RegistrationQuestionTopicSchema.openapi({
              description: "A standard question, whose text, kind and options the Hub sets."
            })
          }),
          z.object({
            id: savedQuestionId,
            topic: z.null().optional(),
            label: z.string().max(SHORT_TEXT_MAX_LENGTH),
            kind: RegistrationQuestionKindSchema,
            required: z.boolean(),
            options: z
              .array(z.object({ id: z.uuid().optional(), label: z.string().max(SHORT_TEXT_MAX_LENGTH) }))
              .max(MAX_QUESTION_OPTIONS)
          })
        ])
      )
      .max(MAX_REGISTRATION_QUESTIONS)
  })
  .openapi({
    description:
      "In Registration mode, the form's questions in order and the capacity. Answered questions keep their kind and are not removed."
  })

const targetCriteria = {
  voiceFamily: VoiceFamilySchema.optional(),
  voiceCapability: VoiceCapabilitySchema.optional(),
  pastGroupType: PastGroupTypeSchema.optional(),
  includesSitting: z.boolean().optional()
}

export const EventFormBodySchema = z
  .object({
    type: EventTypeSchema.optional(),
    title: z.string().max(TITLE_MAX_LENGTH),
    description: NullableEventDocumentSchema.optional(),
    schedule: z.union([
      z.object({ allDay: z.literal(false), startsAt: z.string().optional(), endsAt: z.string().optional() }),
      z.object({ allDay: z.literal(true), firstDay: z.string().optional(), lastDay: z.string().optional() })
    ]),
    callTime: z.string().optional(),
    respondBy: z.string().optional(),
    participationMode: ParticipationModeSchema.optional(),
    locationId: z.string().optional(),
    locationText: optionalText(SHORT_TEXT_MAX_LENGTH),
    organiserGroupId: z.string().optional(),
    rehearsal: z.object({ leaderUserId: z.string().optional() }),
    gig: z.object({
      responsibleUserId: z.string().optional(),
      contactName: optionalText(SHORT_TEXT_MAX_LENGTH),
      contactDetails: optionalText(LONG_TEXT_MAX_LENGTH)
    }),
    social: z.object({ costInfo: optionalText(LONG_TEXT_MAX_LENGTH) }),
    voiceCapabilityTargetsSupported: z.literal(true).optional(),
    targets: z.array(z.object({ groupId: z.string().optional(), ...targetCriteria })).max(50),
    audienceAll: z.boolean().openapi({
      description:
        "Whether everyone in CSK may see it. Without targets it is for everyone too; with targets, only for those. An Event needs this, targets or both."
    }),
    audienceMembership: audienceMembershipSchema.optional(),
    visibility: visibilitySchema.optional(),
    includeFormer: z.boolean().optional().openapi({
      description: "Whether everyone in CSK includes Former members. Ignored without `audienceAll`."
    }),
    details: z
      .array(z.object({ label: z.string().max(DETAIL_LABEL_MAX_LENGTH), value: z.string().max(LONG_TEXT_MAX_LENGTH) }))
      .max(50),
    registration: RegistrationFormBodySchema.optional()
  })
  .openapi("EventForm", {
    description:
      "The Event form. Times are Stockholm wall-clock `YYYY-MM-DDTHH:mm`, days `YYYY-MM-DD`; a missing field is blank."
  })

// A well-formed time Stockholm's clock skips, such as 02:30 when it springs forward, becomes an
// invalid instant, which the module refuses as `invalid-date`.
const instant = z
  .string()
  .refine(isLocalDateTime)
  .transform((local) => stockholmInstant(local) ?? new Date(Number.NaN))
const date = z.string().refine(isIsoDate)
function optionalText(max: number) {
  return z.string().max(max).optional()
}

const optionalId = z.string().min(1).max(SHORT_TEXT_MAX_LENGTH).optional()

/** The module decides what of the document to keep; a client sends the editor's document or null. */
const description = z.unknown().transform((document) => document ?? null)

/**
 * The Event form's request body, as the web app's `eventBody` builds it, as the module's input.
 * Stockholm wall-clock times become instants here.
 */
export const eventFormSchema = z
  .object({
    type: z.enum(EVENT_TYPES as [EventType, ...EventType[]]),
    title: z.string().max(TITLE_MAX_LENGTH),
    description,
    schedule: z.discriminatedUnion("allDay", [
      z.object({ allDay: z.literal(false), startsAt: instant, endsAt: instant }),
      z.object({ allDay: z.literal(true), firstDay: date, lastDay: date })
    ]),
    callTime: instant.optional(),
    respondBy: instant.optional(),
    participationMode: z.enum(PARTICIPATION_MODES as [ParticipationMode, ...ParticipationMode[]]),
    locationId: z.uuid().optional(),
    locationText: optionalText(SHORT_TEXT_MAX_LENGTH),
    organiserGroupId: z.uuid().optional(),
    rehearsal: z.object({ leaderUserId: optionalId }),
    gig: z.object({
      responsibleUserId: optionalId,
      contactName: optionalText(SHORT_TEXT_MAX_LENGTH),
      contactDetails: optionalText(LONG_TEXT_MAX_LENGTH)
    }),
    social: z.object({ costInfo: optionalText(LONG_TEXT_MAX_LENGTH) }),
    targets: z
      .array(
        z
          .object({ groupId: z.uuid().optional(), ...targetCriteria })
          .refine(({ voiceFamily, voiceCapability }) => !(voiceFamily && voiceCapability))
          .refine(({ groupId, voiceFamily, voiceCapability, pastGroupType, includesSitting }) =>
            pastGroupType ? !(groupId || voiceFamily || voiceCapability) : !includesSitting
          )
      )
      .max(50),
    audienceAll: z.boolean(),
    audienceMembership: audienceMembershipSchema.optional(),
    visibility: visibilitySchema.optional(),
    includeFormer: z.boolean().optional(),
    details: z
      .array(z.object({ label: z.string().max(DETAIL_LABEL_MAX_LENGTH), value: z.string().max(LONG_TEXT_MAX_LENGTH) }))
      .max(50),
    registration: RegistrationFormBodySchema.optional()
  })
  .transform((form): EventInput => ({
    ...form,
    targets: form.targets.map(({ groupId, voiceFamily, voiceCapability, pastGroupType, includesSitting }) => ({
      groupId: groupId ?? null,
      voiceFamily: voiceFamily ?? null,
      voiceCapability: voiceCapability ?? null,
      pastGroupType: pastGroupType ?? null,
      includesSitting: includesSitting ?? false
    }))
  }))
