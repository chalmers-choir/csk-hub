import {
  type AbsenceReasonInput,
  archiveAbsenceReason,
  archiveLocation,
  changeEventStatus,
  createAbsenceReason,
  createEvent,
  createLocation,
  createRehearsalSeries,
  deleteEvent,
  type EventAttendanceInput,
  type EventAttendanceSaved,
  type EventResponseInput,
  type EventResponseSaved,
  type EventStatusChange,
  type LocationInput,
  type PublishRehearsalDraftsInput,
  previewRehearsalSeries,
  promoteRegistration,
  removeRegistration,
  publishRehearsalDrafts,
  type RehearsalSeriesInput,
  type RehearsalSeriesPreview,
  type RehearsalSeriesPreviewInput,
  recordEventAttendance,
  renameAbsenceReason,
  respondToEvent,
  saveRegistration,
  setEventLocation,
  updateEvent,
  updateLocation,
  withdrawRegistration
} from "@csk-hub/api-client"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { EVENT_VIOLATIONS } from "@csk-hub/shared/features/events/model"
import { type MutationFunctionContext, mutationOptions } from "@tanstack/react-query"
import { command } from "@/core/api-client/command"
import type { ApiResult } from "@/core/api-client/result"
import { sessionQuery } from "@/core/auth/session"
import type { CommandError } from "@/shared/forms/command-state"
import { optionalText } from "@/shared/forms/values"
import { eventAttendanceQuery, eventPageQuery, eventsQueryKey } from "./queries"
import type { EventCommandError } from "./command-state"
import { eventBody } from "./editor/form-input"

/** The reason picker's value for the User's own words. */
export const OTHER_REASON = "other"

/**
 * Reports a write as Events forms show it: the Events rule the API named (its 409 code), and
 * `access-denied` for a refusal, besides the common failures.
 */
function eventCommand<T>(call: Promise<ApiResult<T>>) {
  return command(call, { kinds: EVENT_VIOLATIONS, denied: "access-denied" })
}

/**
 * A write that refreshes every Events read once it succeeded. The refresh is not awaited: the form
 * reports its success before the refreshed reads re-render the page, which may replace the very
 * dialog that ran the command.
 */
function eventMutation<Input, T>(send: (input: Input) => Promise<ApiResult<T>>) {
  return mutationOptions<T, CommandError<EventCommandError>, Input>({
    mutationFn: (input) => eventCommand(send(input)),
    onSuccess: (_data, _input, _context, { client }) => {
      void client.invalidateQueries({ queryKey: eventsQueryKey })
    }
  })
}

export const createEventMutation = eventMutation((values: EventFormValues) => createEvent({ body: eventBody(values) }))

export function updateEventMutation(eventId: string) {
  return eventMutation((values: EventFormValues) => updateEvent({ path: { eventId }, body: eventBody(values) }))
}

export const changeEventStatusMutation = eventMutation(({ eventId, status }: { eventId: string } & EventStatusChange) =>
  changeEventStatus({ path: { eventId }, body: { status } })
)

export const deleteEventMutation = eventMutation(({ eventId }: { eventId: string }) =>
  deleteEvent({ path: { eventId } })
)

/** Publishes every Draft the dialog lists. */
export const publishRehearsalDraftsMutation = eventMutation((body: PublishRehearsalDraftsInput) =>
  publishRehearsalDrafts({ body })
)

/**
 * The signed-in User's Response from the answer buttons or the dialog. `reason` is the picker's
 * value: a preset reason's id, `OTHER_REASON` for the User's own words in `reasonText`, or nothing.
 */
export type ResponseInput = { eventId: string; reason?: string } & Omit<EventResponseInput, "absenceReasonId">

/** The API knows something the page doesn't, such as that staff have recorded the attendance meanwhile. */
function refreshRefused(error: CommandError<EventCommandError>, { client }: MutationFunctionContext) {
  if (error.kind !== "unexpected") void client.invalidateQueries({ queryKey: eventsQueryKey })
}

/** The page shows the saved Response at once; who else is coming follows when the reads have refreshed. */
export const respondMutation = mutationOptions<EventResponseSaved, CommandError<EventCommandError>, ResponseInput>({
  // The buttons stay usable while an answer saves, so the last tap must also be the last one saved.
  scope: { id: "event-response" },
  mutationFn: ({ eventId, answer, comment, reason, reasonText }) => {
    const picked = optionalText(reason)
    return eventCommand(
      respondToEvent({
        path: { eventId },
        body: {
          answer,
          comment: optionalText(comment),
          absenceReasonId: picked === OTHER_REASON ? undefined : picked,
          reasonText: picked === OTHER_REASON ? optionalText(reasonText) : undefined
        }
      })
    )
  },
  onSuccess: (saved, { eventId }, _context, { client }) => {
    const own = { ...saved, respondedAt: new Date(saved.respondedAt) }
    client.setQueryData(eventPageQuery(eventId).queryKey, (page) =>
      page?.responses ? { ...page, responses: { ...page.responses, own } } : page
    )
    void client.invalidateQueries({ queryKey: eventsQueryKey })
  },
  onError: (error, _input, _context, context) => refreshRefused(error, context)
})

/**
 * Writes the saved record into the page or the roster. The other Events reads load again when they are next
 * opened, so a roll call doesn't reload the whole list for every member.
 */
export const recordAttendanceMutation = (eventId: string, subjectId = "self") =>
  mutationOptions<EventAttendanceSaved, CommandError<EventCommandError>, EventAttendanceInput>({
    // The last tap for a member must be the last one saved, but members don't wait for each other.
    scope: { id: `attendance:${eventId}:${subjectId}` },
    mutationFn: (input) => eventCommand(recordEventAttendance({ path: { eventId }, body: input })),
    onSuccess: async (saved, input, _context, { client }) => {
      const page = eventPageQuery(eventId)
      const roster = eventAttendanceQuery(eventId)
      // In both cases, a read that started before the save would put the old status back.
      if (input.kind === "self") {
        await client.cancelQueries(page)
        client.setQueryData(page.queryKey, (shown) =>
          shown?.attendance ? { ...shown, attendance: { ...shown.attendance, own: saved } } : shown
        )
      } else {
        await client.cancelQueries(roster)
        client.setQueryData(
          roster.queryKey,
          (shown) =>
            shown && {
              ...shown,
              members: shown.members.map((member) => (member.userId === subjectId ? { ...member, ...saved } : member))
            }
        )
      }
      void client.invalidateQueries({ queryKey: eventsQueryKey, refetchType: "none" })
      // The page behind the roster shows the manager's own attendance.
      if (subjectId === client.getQueryData(sessionQuery.queryKey)?.user.id) void client.invalidateQueries(page)
    },
    onError: (error, _input, _context, context) => refreshRefused(error, context)
  })

/**
 * The signed-in User's Registration form: one value per question, text for Text, `checked` for
 * Checkbox and the chosen option ids for the choice kinds.
 */
export type RegistrationFormInput = {
  eventId: string
  answers: { questionId: string; text: string; checked: boolean; optionIds: string[] }[]
}

/** Signs up, or saves the answers of a Registration the User already has; answers with the status. */
export const saveRegistrationMutation = eventMutation(({ eventId, answers }: RegistrationFormInput) =>
  saveRegistration({
    path: { eventId },
    body: {
      answers: answers.map(({ questionId, text, checked, optionIds }) => ({
        questionId,
        text: optionalText(text),
        checked: checked || undefined,
        optionIds: optionIds.length > 0 ? optionIds : undefined
      }))
    }
  })
)

export const withdrawRegistrationMutation = eventMutation(({ eventId }: { eventId: string }) =>
  withdrawRegistration({ path: { eventId } })
)

export const promoteRegistrationMutation = eventMutation(
  ({ eventId, registrationId }: { eventId: string; registrationId: string }) =>
    promoteRegistration({ path: { eventId, registrationId } })
)

export const removeRegistrationMutation = eventMutation(
  ({ eventId, registrationId }: { eventId: string; registrationId: string }) =>
    removeRegistration({ path: { eventId, registrationId } })
)

/** Only the name is required. */
function locationBody({ name, address, mapUrl }: LocationInput): LocationInput {
  return { name, address: optionalText(address), mapUrl: optionalText(mapUrl) }
}

export const createLocationMutation = eventMutation((location: LocationInput) =>
  createLocation({ body: locationBody(location) })
)

export const updateLocationMutation = eventMutation(
  ({ locationId, ...location }: { locationId: string } & LocationInput) =>
    updateLocation({ path: { locationId }, body: locationBody(location) })
)

export const archiveLocationMutation = eventMutation(({ locationId }: { locationId: string }) =>
  archiveLocation({ path: { locationId } })
)

export const createAbsenceReasonMutation = eventMutation(({ label }: AbsenceReasonInput) =>
  createAbsenceReason({ body: { label } })
)

export const renameAbsenceReasonMutation = eventMutation(
  ({ reasonId, label }: { reasonId: string } & AbsenceReasonInput) =>
    renameAbsenceReason({ path: { reasonId }, body: { label } })
)

export const archiveAbsenceReasonMutation = eventMutation(({ reasonId }: { reasonId: string }) =>
  archiveAbsenceReason({ path: { reasonId } })
)

/** The dates a Rehearsal series would take, and which already hold an Event. Changes nothing. */
export const previewRehearsalSeriesMutation = mutationOptions<
  RehearsalSeriesPreview,
  CommandError<EventCommandError>,
  RehearsalSeriesPreviewInput
>({
  mutationFn: (body) => eventCommand(previewRehearsalSeries({ body }))
})

/** Succeeds once the Events reads have refreshed, so the schedule already lists the new Rehearsals. */
export const createRehearsalSeriesMutation = mutationOptions<
  unknown,
  CommandError<EventCommandError>,
  RehearsalSeriesInput
>({
  mutationFn: (body) => eventCommand(createRehearsalSeries({ body })),
  onSuccess: (_data, _body, _context, { client }) => client.invalidateQueries({ queryKey: eventsQueryKey })
})

/**
 * Sets a Rehearsal's Location. Succeeds once the Events reads have refreshed, so the row can show
 * the chosen Location until the saved one arrives.
 */
export const setEventLocationMutation = mutationOptions<
  unknown,
  CommandError<EventCommandError>,
  { eventId: string; locationId: string }
>({
  mutationFn: ({ eventId, locationId }) =>
    eventCommand(setEventLocation({ path: { eventId }, body: { locationId: locationId || null } })),
  onSuccess: (_data, _input, _context, { client }) => client.invalidateQueries({ queryKey: eventsQueryKey })
})
