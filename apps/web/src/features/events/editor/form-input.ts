import { ACTIVE_ONLY } from "@csk-hub/shared/shared/visibility"
import type { EventForm } from "@csk-hub/api-client"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { collectsParticipation, collectsRegistrations, hasOptions } from "@csk-hub/shared/features/events/model"
import { optionalText } from "@/shared/forms/values"

export const EMPTY_EVENT_FORM: Omit<EventFormValues, "type" | "participationMode"> = {
  title: "",
  description: null,
  allDay: false,
  startsAt: "",
  endsAt: "",
  firstDay: "",
  lastDay: "",
  callTime: "",
  respondBy: "",
  locationId: "",
  locationText: "",
  organiserGroupId: "",
  leaderUserId: "",
  responsibleUserId: "",
  contactName: "",
  contactDetails: "",
  costInfo: "",
  targets: [],
  audienceAll: true,
  visibleToAll: false,
  audienceMembership: ACTIVE_ONLY,
  includeFormer: false,
  details: [],
  registrationCapacity: "",
  questions: []
}

/**
 * The Event form's values as the body of the create and update requests. A field the form does
 * not show at the moment, such as the last day of a timed Event or a Gig's contact on a Rehearsal,
 * is left out, as is a blank one. Rules the API enforces, such as a blank title or an end before
 * the start, are left to it, so its violation can name the field.
 */
export function eventBody(values: EventFormValues): EventForm {
  const { type, allDay } = values
  // Without a Target left, "everyone may see it" would make the Event one for everyone.
  const openToAll = values.audienceAll || (values.visibleToAll && values.targets.length > 0)
  const shown = (value: string, when: boolean) => (when ? optionalText(value) : undefined)
  return {
    type: values.type,
    title: values.title,
    // The editor's document; the API decides what of it to keep.
    description: values.description,
    schedule: allDay
      ? { allDay, firstDay: optionalText(values.firstDay), lastDay: optionalText(values.lastDay) }
      : { allDay, startsAt: optionalText(values.startsAt), endsAt: optionalText(values.endsAt) },
    callTime: optionalText(values.callTime),
    respondBy: shown(values.respondBy, collectsParticipation(values.participationMode)),
    participationMode: values.participationMode,
    locationId: optionalText(values.locationId),
    locationText: optionalText(values.locationText),
    organiserGroupId: optionalText(values.organiserGroupId),
    rehearsal: { leaderUserId: shown(values.leaderUserId, type === "Rehearsal") },
    gig: {
      responsibleUserId: shown(values.responsibleUserId, type === "Gig"),
      contactName: shown(values.contactName, type === "Gig"),
      contactDetails: shown(values.contactDetails, type === "Gig")
    },
    social: { costInfo: shown(values.costInfo, type === "Social") },
    voiceCapabilityTargetsSupported: true as const,
    audienceAll: openToAll,
    targets: values.audienceAll
      ? []
      : values.targets.map((row) => ({
          groupId: row.groupId || undefined,
          voiceFamily: row.voiceFamily || undefined,
          voiceCapability: row.voiceCapability || undefined,
          pastGroupType: row.pastGroupType || undefined,
          includesSitting: row.includesSitting || undefined
        })),
    visibility: values.visibility,
    audienceMembership: values.audienceMembership,
    includeFormer: openToAll && values.includeFormer,
    details: values.details.map(({ label, value }) => ({ label, value })),
    registration: collectsRegistrations(values.participationMode) ? registrationBody(values) : undefined
  }
}

/** A blank capacity is no limit; one that is not a whole number is left for the API to refuse. */
function registrationBody({ registrationCapacity, questions }: EventFormValues) {
  const capacity = optionalText(registrationCapacity)
  return {
    capacity: capacity === undefined ? undefined : Number(capacity),
    questions: questions.map(({ id, label, kind, required, topic, options }) =>
      topic
        ? { id: id || undefined, topic }
        : {
            id: id || undefined,
            label,
            kind,
            required,
            options: hasOptions(kind)
              ? options.map((option) => ({ id: option.id || undefined, label: option.label }))
              : []
          }
    )
  }
}
