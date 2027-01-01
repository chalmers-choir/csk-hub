import { PAST_GROUP_TYPES } from "@csk-hub/shared/core/org-structure"
import { audienceMembershipSchema, visibilitySchema } from "@csk-hub/shared/shared/visibility"
import { eventDocument } from "@csk-hub/shared/features/events/event-document"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import {
  EVENT_TYPES,
  type EventType,
  PARTICIPATION_MODES,
  type ParticipationMode,
  REGISTRATION_QUESTION_KINDS,
  type RegistrationQuestionKind,
  type RegistrationQuestionTopic
} from "@csk-hub/shared/features/events/model"
import { REGISTRATION_QUESTION_TOPIC_VALUES } from "@csk-hub/shared/shared/enum-values"
import { isVoiceDivision, isVoiceFamily } from "@csk-hub/shared/features/voice/model"

const TEXT_FIELDS = [
  "title",
  "startsAt",
  "endsAt",
  "firstDay",
  "lastDay",
  "callTime",
  "respondBy",
  "locationId",
  "locationText",
  "organiserGroupId",
  "leaderUserId",
  "responsibleUserId",
  "contactName",
  "contactDetails",
  "costInfo",
  "registrationCapacity"
] as const satisfies readonly (keyof EventFormValues)[]

function isEventType(value: unknown): value is EventType {
  return EVENT_TYPES.includes(value as EventType)
}

function isQuestionKind(value: unknown): value is RegistrationQuestionKind {
  return REGISTRATION_QUESTION_KINDS.includes(value as RegistrationQuestionKind)
}

function isQuestionTopic(value: unknown): value is RegistrationQuestionTopic {
  return REGISTRATION_QUESTION_TOPIC_VALUES.includes(value as RegistrationQuestionTopic)
}

function rows(value: unknown) {
  return Array.isArray(value)
    ? value.filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null)
    : []
}

function string(value: unknown) {
  return typeof value === "string" ? value : ""
}

function isParticipationMode(value: unknown): value is ParticipationMode {
  return PARTICIPATION_MODES.includes(value as ParticipationMode)
}

/** Null for a copy this form could not have written. */
export function parseStoredEvent(value: unknown): EventFormValues | null {
  if (typeof value !== "object" || value === null) return null
  const stored = value as Record<string, unknown>
  if (!isEventType(stored.type) || !isParticipationMode(stored.participationMode)) return null
  const text = (field: string) => (typeof stored[field] === "string" ? (stored[field] as string) : "")
  const list = (field: string) => rows(stored[field])

  const visibility = visibilitySchema.optional().safeParse(stored.visibility)
  const membership = audienceMembershipSchema.optional().safeParse(stored.audienceMembership)
  if (!visibility.success || !membership.success) return null
  const targets: EventFormValues["targets"] = []
  for (const row of list("targets")) {
    const voice = row.voiceFamily
    // An invalid stored voice must not silently become "any voice", broadening the audience.
    if (voice !== "" && !isVoiceFamily(voice)) return null
    const capability = row.voiceCapability ?? ""
    if (capability !== "" && !isVoiceDivision(capability)) return null
    if (voice && capability) return null
    const pastGroupType = row.pastGroupType ? PAST_GROUP_TYPES.find((type) => type === row.pastGroupType) : ""
    if (pastGroupType === undefined) return null
    targets.push({
      groupId: typeof row.groupId === "string" ? row.groupId : "",
      voiceFamily: voice,
      voiceCapability: capability,
      pastGroupType,
      includesSitting: row.includesSitting === true
    })
  }

  return {
    ...(Object.fromEntries(TEXT_FIELDS.map((field) => [field, text(field)])) as Pick<
      EventFormValues,
      (typeof TEXT_FIELDS)[number]
    >),
    type: stored.type,
    participationMode: stored.participationMode,
    allDay: stored.allDay === true,
    description: eventDocument.normalize(stored.description),
    targets,
    // A copy from before everyone was a choice of its own must be given an audience again, not shown to everyone.
    audienceAll: stored.audienceAll === true,
    visibleToAll: stored.visibleToAll === true,
    ...(visibility.data ? { visibility: visibility.data } : {}),
    ...(membership.data ? { audienceMembership: membership.data } : {}),
    includeFormer: stored.includeFormer === true,
    details: list("details").map((row) => ({
      label: typeof row.label === "string" ? row.label : "",
      value: typeof row.value === "string" ? row.value : ""
    })),
    questions: list("questions").flatMap((row) =>
      isQuestionKind(row.kind)
        ? [
            {
              id: string(row.id),
              label: string(row.label),
              kind: row.kind,
              required: row.required === true,
              topic: isQuestionTopic(row.topic) ? row.topic : null,
              options: rows(row.options).map((option) => ({ id: string(option.id), label: string(option.label) }))
            }
          ]
        : []
    )
  }
}

/**
 * A short fingerprint of the saved Event the form was loaded from. Events keep no edit time, so
 * the content itself tells a copy of an older version apart from one of the current.
 */
export function eventFormVersion(values: EventFormValues) {
  const text = JSON.stringify(values)
  // FNV-1a: cheap, stable, and plenty to tell two versions of one Event apart.
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}
