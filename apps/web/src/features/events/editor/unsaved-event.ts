import { eventDocument } from "@csk-hub/shared/features/events/event-document"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import {
  EVENT_TYPES,
  type EventType,
  PARTICIPATION_MODES,
  type ParticipationMode
} from "@csk-hub/shared/features/events/model"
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
  "costInfo"
] as const satisfies readonly (keyof EventFormValues)[]

function isEventType(value: unknown): value is EventType {
  return EVENT_TYPES.includes(value as EventType)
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
  const list = (field: string) =>
    Array.isArray(stored[field])
      ? (stored[field] as unknown[]).filter(
          (row): row is Record<string, unknown> => typeof row === "object" && row !== null
        )
      : []

  const targets: EventFormValues["targets"] = []
  for (const row of list("targets")) {
    const voice = row.voiceFamily
    // An invalid stored voice must not silently become "any voice", broadening the audience.
    if (voice !== "" && !isVoiceFamily(voice)) return null
    const capability = row.voiceCapability ?? ""
    if (capability !== "" && !isVoiceDivision(capability)) return null
    if (voice && capability) return null
    targets.push({
      groupId: typeof row.groupId === "string" ? row.groupId : "",
      voiceFamily: voice,
      voiceCapability: capability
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
    details: list("details").map((row) => ({
      label: typeof row.label === "string" ? row.label : "",
      value: typeof row.value === "string" ? row.value : ""
    }))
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
