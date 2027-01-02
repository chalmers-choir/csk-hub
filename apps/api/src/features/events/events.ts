import { type MembershipSelection, NOBODY_ELSE, type Visibility } from "@csk-hub/shared/shared/visibility"
import { addDays, type IsoDate, stockholmDate, stockholmInstant, stockholmToday } from "@csk-hub/shared/core/dates"
import {
  isInOrganisationYear,
  isOneAudienceKind,
  isPastCommittee,
  isPrivateAudience,
  type PastGroupType
} from "@csk-hub/shared/core/org-structure"
import { eventDocument } from "@csk-hub/shared/features/events/event-document"
import {
  collectsRegistrations,
  DEFAULT_PARTICIPATION_MODE,
  type EventType,
  type ParticipationMode
} from "@csk-hub/shared/features/events/model"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { eq } from "drizzle-orm"
import type { ManagedStorage } from "@/core/storage"
import { PhotoUnavailable, syncContentPhotos } from "@/core/storage/content-photos"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import {
  event,
  eventDetail,
  eventRegistration,
  eventRegistrationQuestion,
  eventTarget,
  gig,
  location,
  rehearsal,
  socialEvent
} from "@/core/db/schema/events"
import { listGroupNames, lockGroupForReference } from "@/features/org-structure"
import { RuleViolation, runEventCommand, optionalText as text } from "./operation"
import { eventRefreshRecipients, queueEventRefresh, queueEventMentions } from "./refresh"
import { type RegistrationQuestionInput, saveRegistrationQuestions } from "./registrations/questions"
import { countConfirmed, fillFreedPlaces, lockRegistrationEvent } from "./registrations/queue"

/**
 * When an Event happens. A timed Event takes its instants; an all-day Event takes calendar
 * dates, its first and last day, and is stored from 00:00 on the first day to 00:00 on the day
 * after the last, in Europe/Stockholm.
 */
export type EventSchedule =
  | { allDay: false; startsAt: Date; endsAt: Date }
  | { allDay: true; firstDay: IsoDate; lastDay: IsoDate }

/** Names one thing. */
export type EventTargetInput = {
  groupId: string | null
  voiceCapability?: VoiceDivision | null
  /** Every past committee of the type, and with `includesSitting` the sitting one. */
  pastGroupType?: PastGroupType | null
  includesSitting?: boolean
}

/** Such as "Dress code: Kavaj". */
export type EventDetailInput = { label: string; value: string }

/** Blank optional text is stored as absent. */
export type EventInput = {
  type: EventType
  title: string
  /** The editor's document, untrusted: parsed through the Events document schema, null when nothing is left to read. */
  description?: unknown
  schedule: EventSchedule
  callTime?: Date | null
  /** The database refuses one with mode None. */
  respondBy?: Date | null
  /** Omitted for the type's default. */
  participationMode?: ParticipationMode
  locationId?: string | null
  /** A detail such as "room 3", or a one-off place. */
  locationText?: string | null
  /** Without one, the member who creates the Event organises it. */
  organiserGroupId?: string | null
  /** Only the fields for `type` are kept; the rest are ignored. */
  rehearsal?: { leaderUserId?: string | null }
  gig?: { responsibleUserId?: string | null; contactName?: string | null; contactDetails?: string | null }
  social?: { costInfo?: string | null }
  audienceMembership: MembershipSelection
  /** Who may see it outside the audience. */
  visibility: Visibility
  /** For everyone in CSK, or else for Targets of one kind. An Event with neither or both is refused. */
  audienceAll?: boolean
  targets?: EventTargetInput[]
  details?: EventDetailInput[]
  /** Only in Registration mode; otherwise the Event has neither. */
  registration?: { capacity?: number | null; questions?: RegistrationQuestionInput[] }
}

/**
 * Creates a Draft with its extension row, Targets and Event details, in one transaction. Without
 * a Participation mode it takes the type's default. A Location and an Organiser group must be
 * active, as must every Target group. Of the annual Groups, this year's may organise, and those of
 * the Event's own year may be Targets. A Series, if given, is the one this Event is an occurrence of.
 */
export function createEvent(
  database: Database,
  input: EventInput & { createdBy: string | null; seriesId?: string | null; storage?: ManagedStorage }
) {
  return runEventCommand(database, async (tx) => {
    const values = await eventValues(tx, input, undefined)
    const [created] = await tx
      .insert(event)
      .values({
        ...values,
        status: "Draft",
        createdBy: input.createdBy,
        seriesId: input.seriesId ?? null
      })
      .returning({ id: event.id })
    if (!created) throw new Error("Event creation did not return a record.")
    await syncEventPhotos(tx, input.storage, created.id, values.description, input.createdBy)
    await writeParts(tx, created.id, input, { startsAt: values.startsAt, keptGroups: new Set() })
    if (collectsRegistrations(values.participationMode)) {
      await saveRegistrationQuestions(tx, created.id, input.registration?.questions ?? [])
    }
    return created
  })
}

/**
 * Saves the whole form as one change: the fields, the extension fields, the Targets (replaced
 * as a set), the Event details (replaced in order) and the Registration questions. Changing the
 * type replaces the extension row. The status is untouched; see `changeEventStatus`.
 *
 * A capacity is never below the places already confirmed. While Registration is open, places a
 * raised capacity or a later deadline frees go to the queue.
 *
 * What the Event already had is kept even if it has been archived since: its Location, its
 * Organiser group and its Target groups. Anything newly chosen must be active.
 */
export function updateEvent(
  database: Database,
  { eventId, actorId, ...input }: EventInput & { eventId: string; actorId?: string; storage?: ManagedStorage }
) {
  return runEventCommand(database, async (tx) => {
    const [current] = await tx
      .select({
        locationId: event.locationId,
        organiserGroupId: event.organiserGroupId,
        description: event.description,
        status: event.status
      })
      .from(event)
      .where(eq(event.id, eventId))
      .for("update")
    if (!current) throw new RuleViolation("event-not-found")
    const currentTargets = await tx
      .select({ groupId: eventTarget.groupId })
      .from(eventTarget)
      .where(eq(eventTarget.eventId, eventId))

    const values = await eventValues(tx, input, current)
    await prepareRegistration(tx, eventId, values)
    const selection = eq(event.id, eventId)
    // Former readers must refresh too when the date, organiser or Targets change.
    const previousReaders = await eventRefreshRecipients(tx, selection)
    // The extension rows pin the Event's type through a foreign key, so they go before it changes.
    await deleteExtensions(tx, eventId)
    await tx.update(event).set(values).where(eq(event.id, eventId))
    await tx.delete(eventTarget).where(eq(eventTarget.eventId, eventId))
    await tx.delete(eventDetail).where(eq(eventDetail.eventId, eventId))
    const kept = new Set(currentTargets.flatMap(({ groupId }) => (groupId ? [groupId] : [])))
    await writeParts(tx, eventId, input, { startsAt: values.startsAt, keptGroups: kept })
    if (collectsRegistrations(values.participationMode)) {
      await saveRegistrationQuestions(tx, eventId, input.registration?.questions ?? [])
      await fillFreedPlaces(tx, await lockRegistrationEvent(tx, eventId), new Date())
    }
    const readers = await eventRefreshRecipients(tx, selection)
    if (current.status === "Published" && actorId) {
      const { title, description } = values
      const edited = { id: eventId, title, description, previous: current.description }
      await queueEventMentions(tx, edited, { actorId, readers })
    }
    await queueEventRefresh(tx, [...previousReaders, ...readers], eventId)
  })
}

/**
 * Before the Event row changes: an Event leaving Registration mode drops its unanswered questions,
 * or is refused if anyone has registered, and a capacity may not drop below the confirmed places.
 */
async function prepareRegistration(
  tx: Transaction,
  eventId: string,
  values: { participationMode: ParticipationMode; registrationCapacity: number | null }
) {
  if (!collectsRegistrations(values.participationMode)) {
    const [registered] = await tx
      .select({ id: eventRegistration.id })
      .from(eventRegistration)
      .where(eq(eventRegistration.eventId, eventId))
      .limit(1)
    if (registered) throw new RuleViolation("participation-mode-locked")
    await tx.delete(eventRegistrationQuestion).where(eq(eventRegistrationQuestion.eventId, eventId))
    return
  }
  if (values.registrationCapacity !== null && values.registrationCapacity < (await countConfirmed(tx, eventId))) {
    throw new RuleViolation("capacity-below-confirmed")
  }
}

/**
 * Changes only the Event's Location, or clears it with null; its free-text place is left as it
 * is. A newly chosen Location must be active; the one the Event already has may stay archived.
 */
export function setEventLocation(
  database: Database,
  { eventId, locationId }: { eventId: string; locationId: string | null }
) {
  return runEventCommand(database, async (tx) => {
    const [current] = await tx
      .select({ locationId: event.locationId })
      .from(event)
      .where(eq(event.id, eventId))
      .for("update")
    if (!current) throw new RuleViolation("event-not-found")
    if (locationId) await requireLocation(tx, locationId, locationId === current.locationId)
    const selection = eq(event.id, eventId)
    await tx.update(event).set({ locationId }).where(selection)
    await queueEventRefresh(tx, await eventRefreshRecipients(tx, selection), eventId)
  })
}

type CurrentReferences = { locationId: string | null; organiserGroupId: string | null }

/** Checks what the database cannot. */
async function eventValues(tx: Transaction, input: EventInput, current: CurrentReferences | undefined) {
  const { startsAt, endsAt } = scheduleInstants(input.schedule)
  if (!isValidInstant(input.callTime) || !isValidInstant(input.respondBy)) throw new RuleViolation("invalid-date")
  const locationId = input.locationId ?? null
  const organiserGroupId = input.organiserGroupId ?? null

  if (locationId) await requireLocation(tx, locationId, locationId === current?.locationId)
  if (organiserGroupId) {
    await requireOrganiser(tx, organiserGroupId, organiserGroupId === current?.organiserGroupId)
  }

  const isPrivate = await checkAudience(tx, input)

  const participationMode = input.participationMode ?? DEFAULT_PARTICIPATION_MODE[input.type]
  const capacity = collectsRegistrations(participationMode) ? (input.registration?.capacity ?? null) : null
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1)) throw new RuleViolation("capacity-invalid")

  return {
    type: input.type,
    title: input.title.trim(),
    description: descriptionOf(input.description),
    startsAt,
    endsAt,
    allDay: input.schedule.allDay,
    callTime: input.callTime ?? null,
    respondBy: input.respondBy ?? null,
    participationMode,
    registrationCapacity: capacity,
    locationId,
    locationText: text(input.locationText),
    organiserGroupId,
    audienceMembership: input.audienceMembership,
    visibility: isPrivate ? NOBODY_ELSE : input.visibility,
    audienceAll: Boolean(input.audienceAll)
  }
}

/** Whether an Event with this audience is private, as for a committee or pateter: nobody else may see it. */
async function checkAudience(tx: Transaction, { audienceAll, targets = [] }: EventInput) {
  if (!audienceAll && targets.length === 0) throw new RuleViolation("audience-choice-required")
  if (targets.some(({ groupId, voiceCapability, pastGroupType }) => !groupId && !voiceCapability && !pastGroupType))
    throw new RuleViolation("target-empty")

  const groups = await listGroupNames(
    tx,
    targets.flatMap(({ groupId }) => (groupId ? [groupId] : []))
  )
  if ((audienceAll && targets.length > 0) || !isOneAudienceKind(targets, groups))
    throw new RuleViolation("target-kinds-mixed")
  return isPrivateAudience(targets, groups)
}

/**
 * The description as the Events document schema keeps it. Nothing to read is stored as null, but
 * words the schema refuses outright, which the editor never sends, are refused rather than lost.
 */
function descriptionOf(value: unknown) {
  if (value == null) return null
  const document = eventDocument.normalize(value)
  if (!document && hasWords(value)) throw new RuleViolation("description-invalid")
  return document
}

function hasWords(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false
  const node = value as { text?: unknown; content?: unknown }
  if (typeof node.text === "string" && node.text.trim() !== "") return true
  return Array.isArray(node.content) && node.content.some(hasWords)
}

function isValidInstant(instant: Date | null | undefined) {
  return instant == null || !Number.isNaN(instant.getTime())
}

function scheduleInstants(schedule: EventSchedule) {
  if (!schedule.allDay) {
    if (!isValidInstant(schedule.startsAt) || !isValidInstant(schedule.endsAt)) throw new RuleViolation("invalid-date")
    return { startsAt: schedule.startsAt, endsAt: schedule.endsAt }
  }
  const startsAt = stockholmInstant(schedule.firstDay)
  const lastDay = stockholmInstant(schedule.lastDay)
  if (!startsAt || !lastDay) throw new RuleViolation("invalid-date")
  return { startsAt, endsAt: stockholmInstant(addDays(schedule.lastDay, 1)) as Date }
}

async function writeParts(
  tx: Transaction,
  eventId: string,
  input: EventInput,
  { startsAt, keptGroups }: { startsAt: Date; keptGroups: Set<string> }
) {
  await writeExtension(tx, eventId, input)

  const targets = input.targets ?? []
  const groupIds = [...new Set(targets.flatMap(({ groupId }) => (groupId ? [groupId] : [])))]
  for (const groupId of groupIds) {
    await requireTargetGroup(tx, groupId, { startsAt, alreadyUsed: keptGroups.has(groupId) })
  }
  if (targets.length > 0) {
    await tx.insert(eventTarget).values(targets.map((target) => ({ eventId, ...target })))
  }

  const details = (input.details ?? []).map(({ label, value }) => ({ label: label.trim(), value: value.trim() }))
  if (details.some(({ label, value }) => !label || !value)) throw new RuleViolation("detail-incomplete")
  if (details.length > 0) {
    await tx.insert(eventDetail).values(details.map((detail, index) => ({ eventId, ...detail, sortOrder: index })))
  }
}

async function writeExtension(tx: Transaction, eventId: string, input: EventInput) {
  if (input.type === "Rehearsal") {
    const leaderUserId = await existingUser(tx, input.rehearsal?.leaderUserId)
    await tx.insert(rehearsal).values({ eventId, leaderUserId })
  } else if (input.type === "Gig") {
    const responsibleUserId = await existingUser(tx, input.gig?.responsibleUserId)
    await tx.insert(gig).values({
      eventId,
      responsibleUserId,
      contactName: text(input.gig?.contactName),
      contactDetails: text(input.gig?.contactDetails)
    })
  } else if (input.type === "Social") {
    await tx.insert(socialEvent).values({ eventId, costInfo: text(input.social?.costInfo) })
  }
}

async function deleteExtensions(tx: Transaction, eventId: string) {
  await tx.delete(rehearsal).where(eq(rehearsal.eventId, eventId))
  await tx.delete(gig).where(eq(gig.eventId, eventId))
  await tx.delete(socialEvent).where(eq(socialEvent.eventId, eventId))
}

async function existingUser(tx: Transaction, userId: string | null | undefined) {
  if (!userId) return null
  const [row] = await tx.select({ id: user.id }).from(user).where(eq(user.id, userId))
  if (!row) throw new RuleViolation("user-not-found")
  return row.id
}

/** A Location the Event may use, locked against concurrent archiving. An archived one only if the Event already had it. */
async function requireLocation(tx: Transaction, locationId: string, alreadyUsed: boolean) {
  const [row] = await tx
    .select({ active: location.active })
    .from(location)
    .where(eq(location.id, locationId))
    .for("share")
  if (!row) throw new RuleViolation("location-not-found")
  if (!row.active && !alreadyUsed) throw new RuleViolation("location-archived")
}

/** Locked against concurrent archiving. An archived Group, or last year's committee, stays only if the Event has it. */
async function requireOrganiser(tx: Transaction, groupId: string, alreadyUsed: boolean) {
  const group = await lockGroupForReference(tx, groupId)
  if (!group) throw new RuleViolation("organiser-group-not-found")
  if (alreadyUsed) return
  if (!group.active) throw new RuleViolation("organiser-group-archived")
  if (!isInOrganisationYear(group.organisationYear, stockholmToday()))
    throw new RuleViolation("organiser-group-other-year")
}

/**
 * Locked against concurrent archiving. A committee has no members before its year. Once it is over, the Event is for
 * its pateter.
 */
async function requireTargetGroup(
  tx: Transaction,
  groupId: string,
  { startsAt, alreadyUsed }: { startsAt: Date; alreadyUsed: boolean }
) {
  const group = await lockGroupForReference(tx, groupId)
  if (!group) throw new RuleViolation("target-group-not-found")
  const eventDay = stockholmDate(startsAt)
  if (isPastCommittee(group, eventDay)) return
  if (!group.active && !alreadyUsed) throw new RuleViolation("target-group-archived")
  if (!isInOrganisationYear(group.organisationYear, eventDay)) throw new RuleViolation("target-group-other-year")
}

async function syncEventPhotos(
  tx: Transaction,
  storage: ManagedStorage | undefined,
  eventId: string,
  description: ReturnType<typeof descriptionOf>,
  actorId: string | null
) {
  try {
    await syncContentPhotos(tx, storage, { eventId }, description, actorId)
  } catch (error) {
    if (error instanceof PhotoUnavailable) throw new RuleViolation("description-invalid")
    throw error
  }
}
