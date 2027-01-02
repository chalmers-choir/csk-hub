import { PAST_GROUP_TYPES } from "@csk-hub/shared/core/org-structure"
import {
  EVENT_STATUSES,
  EVENT_TYPES,
  EVENT_VIOLATIONS,
  OFFICIAL_EVENT_TYPES,
  type EventStatus,
  type EventType,
  PARTICIPATION_MODES,
  type ParticipationMode,
  REHEARSAL_KINDS
} from "@csk-hub/shared/features/events/model"
import { VOICE_DIVISIONS } from "@csk-hub/shared/features/voice/model"
import {
  REGISTRATION_QUESTION_KIND_VALUES,
  REGISTRATION_QUESTION_TOPIC_VALUES,
  REGISTRATION_STATUS_VALUES
} from "@csk-hub/shared/shared/enum-values"
import { z } from "@hono/zod-openapi"
import { domainErrorResponse, errorResponses } from "@/core/http"
import { NullableGroupLabelSchema } from "@/features/org-structure"

export const EventTypeSchema = z.enum(EVENT_TYPES as [EventType, ...EventType[]])

export const RehearsalKindSchema = z.enum(REHEARSAL_KINDS)

export const EventStatusSchema = z.enum(EVENT_STATUSES as [EventStatus, ...EventStatus[]])

export const ParticipationModeSchema = z.enum(PARTICIPATION_MODES as [ParticipationMode, ...ParticipationMode[]])

// Inline rather than a named component: OpenAPI 3.0 cannot mark a `$ref` nullable, and every use is.
export const NullableEventDocumentSchema = z.record(z.string(), z.unknown()).nullable().openapi({
  description:
    "An Event description: the editor's document (ProseMirror JSON) with emphasis, lists and links; null when empty."
})

/**
 * An Event's id. A command answers a malformed one with `VALIDATION_FAILED`; a read answers it
 * 404 like a missing Event (`invalidParams: notFound`).
 */
export const eventIdParams = z.object({ eventId: z.uuid() })

export const whenQuery = z.enum(["upcoming", "past"]).default("upcoming")

export const violations = {
  ...domainErrorResponse("EventViolation", EVENT_VIOLATIONS),
  description: "An Events rule refused the operation; nothing was saved."
}

export const commandFailures = {
  400: errorResponses[400],
  401: errorResponses[401],
  403: errorResponses[403],
  409: violations
}

export const ManagementCapabilitiesSchema = z
  .object({
    hasOwnEvents: z.boolean().openapi({ description: "Whether My Events has anything in it, whatever its date." }),
    createOfficial: z
      .array(z.enum(OFFICIAL_EVENT_TYPES))
      .openapi({ description: "The official types that the caller may create." }),
    administer: z
      .boolean()
      .openapi({ description: "May administer every Event, the Locations and the Absence reasons." }),
    scheduleRehearsals: z.boolean().openapi({ description: "May use the Rehearsal schedule." })
  })
  .openapi("EventManagementCapabilities", { description: "UI hints; every operation checks again." })

export const PastGroupTypeSchema = z.enum(PAST_GROUP_TYPES)

export const VoiceCapabilitySchema = z.enum(VOICE_DIVISIONS)

export const TargetSchema = z.object({
  group: NullableGroupLabelSchema,
  voiceCapability: VoiceCapabilitySchema.nullable(),
  pastGroupType: PastGroupTypeSchema.nullable().openapi({
    description: "In place of the rest: every past committee of the type, and with `includesSitting` the sitting one."
  }),
  includesSitting: z.boolean()
})

export const RegistrationQuestionKindSchema = z.enum(REGISTRATION_QUESTION_KIND_VALUES)

export const RegistrationQuestionTopicSchema = z.enum(REGISTRATION_QUESTION_TOPIC_VALUES)

export const RegistrationStatusSchema = z.enum(REGISTRATION_STATUS_VALUES).openapi({
  description: "Registered holds a confirmed place; Waitlisted waits for one in sign-up order."
})

export const RegistrationQuestionSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: RegistrationQuestionKindSchema,
  required: z.boolean(),
  topic: RegistrationQuestionTopicSchema.nullable().openapi({
    description: "Set for a standard question, which the Hub words: its label and its options' labels are keys."
  }),
  options: z
    .array(z.object({ id: z.string(), label: z.string() }))
    .openapi({ description: "Only for the choice kinds." })
})

export const RegistrationAnswerSchema = z.object({
  questionId: z.string(),
  text: z.string().nullable(),
  checked: z.boolean().nullable(),
  optionIds: z.array(z.string())
})
