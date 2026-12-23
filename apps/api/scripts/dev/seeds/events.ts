#!/usr/bin/env bun
import { currentOrganisationYear, GroupType } from "@csk-hub/shared/core/org-structure"
import { and, asc, eq, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm"
import type { PgInsertValue } from "drizzle-orm/pg-core"
import type { Database } from "@/core/db"
import type { Db } from "@/core/db/client"
import { user } from "@/core/db/schema/auth"
import {
  absenceReason,
  event,
  eventDetail,
  eventResponse,
  eventSeries,
  eventTarget,
  gig,
  location,
  rehearsal,
  socialEvent
} from "@/core/db/schema/events"
import { directMembership, group, section } from "@/core/db/schema/org-structure"
import { runSeed } from "./run"

/**
 * Writes the tables directly, so scripts never depend on a feature, and keeps the Events rules by
 * hand: every Rehearsal, Gig and Social has its extension row, the Participation mode is the type's
 * default, the database turns Stockholm wall-clock times into instants, and every Response comes
 * from the Event's Audience. Needs the example groups.
 */

// Column values may be SQL, so the database can read Stockholm wall-clock times.
type EventValues = PgInsertValue<typeof event> & { title: string }

const TIME_ZONE = "Europe/Stockholm"
const ABSENCE_REASONS = ["Sick", "Exam", "Work", "Travelling"] as const
const SERIES_WEEKS = 4

const CHOIRS = [
  {
    name: "KK",
    section: "KKB",
    rehearsal: { day: 3, start: "18:30", end: "21:00" },
    sectional: 7,
    extraRehearsal: 12,
    concert: 54
  },
  {
    name: "MK",
    section: "MKT1",
    rehearsal: { day: 1, start: "18:15", end: "20:45" },
    sectional: 9,
    extraRehearsal: 13,
    concert: 53
  },
  {
    name: "DK",
    section: "DKS1",
    rehearsal: { day: 2, start: "18:15", end: "20:45" },
    sectional: 11,
    extraRehearsal: 19,
    concert: 55
  }
] as const

function at(from: string, days: number, time: string): SQL<Date> {
  return sql<Date>`(${`${addDays(from, days)} ${time}`}::timestamp AT TIME ZONE ${TIME_ZONE})`
}

function today() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE }).format(new Date())
}

// Every run lays its week out the same way.
function nextMonday(date: string) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
  return addDays(date, weekday === 1 ? 7 : (8 - weekday) % 7)
}

function addDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number]
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/**
 * Safe to run again: an example whose title already exists is left as it is, as is the series. One
 * transaction, so a refused run leaves nothing behind.
 */
export function seedEvents(database: Database, from = today()) {
  return database.transaction(async (tx) => seed(tx, nextMonday(from)))
}

async function seed(database: Database, monday: string) {
  // One at a time: a transaction is one connection.
  const gigmasteri = await requireGroup(database, null, GroupType.GigCommittee, monday)
  const sexmasteri = await requireGroup(database, null, GroupType.SocialCommittee, monday)
  const board = await requireGroup(database, null, GroupType.Board, monday)
  const gigGroup = await findOrCreateGroup(database, "Alumnikväll", GroupType.GigGroup)
  const scania = await findOrCreateLocation(database, "Scania", "Chalmersplatsen 1, Göteborg")
  const karhuset = await findOrCreateLocation(database, "Kårhuset", "Chalmersplatsen 1, Göteborg")
  const [leader, responsible] = await activeUsers(database)
  const created: string[] = []

  const add = async (
    values: EventValues,
    parts: {
      targets?: { groupId?: string; voiceFamily?: "S" | "A" | "T" | "B" }[]
      details?: [string, string][]
      extension?: (eventId: string) => Promise<unknown>
    } = {}
  ) => {
    const [row] = await database.insert(event).values(values).returning({ id: event.id })
    if (!row) throw new Error(`No Event created for ${values.title}.`)
    await parts.extension?.(row.id)
    if (parts.targets?.length) {
      await database.insert(eventTarget).values(
        parts.targets.map((target) => ({
          eventId: row.id,
          groupId: target.groupId ?? null,
          voiceFamily: target.voiceFamily ?? null
        }))
      )
    }
    if (parts.details?.length) {
      await database
        .insert(eventDetail)
        .values(parts.details.map(([label, value], sortOrder) => ({ eventId: row.id, label, value, sortOrder })))
    }
    created.push(values.title)
    return row.id
  }
  const missing = async (title: string) => !(await eventTitled(database, title))

  for (const choir of CHOIRS) {
    const choirId = await requireGroup(database, choir.name, GroupType.Choir)
    const sectionId = await requireSection(database, choirId, choir.section.slice(choir.name.length))

    const seriesName = `${choir.name} rehearsals, ${term(monday)}`
    const [series] = await database.select().from(eventSeries).where(eq(eventSeries.name, seriesName))
    if (!series) {
      const [newSeries] = await database.insert(eventSeries).values({ name: seriesName }).returning()
      if (!newSeries) throw new Error("No series created.")
      for (let week = 0; week < SERIES_WEEKS; week++) {
        await add(
          {
            type: "Rehearsal",
            status: "Published",
            title: `${choir.name} rehearsal`,
            startsAt: at(monday, choir.rehearsal.day + 7 * week, choir.rehearsal.start),
            endsAt: at(monday, choir.rehearsal.day + 7 * week, choir.rehearsal.end),
            participationMode: "ResponseRequiredStrict",
            locationId: scania,
            organiserGroupId: choirId,
            seriesId: newSeries.id
          },
          {
            targets: [{ groupId: choirId }],
            extension: (eventId) => database.insert(rehearsal).values({ eventId })
          }
        )
      }
    }

    const sectional = `${choir.section} stämrep`
    if (await missing(sectional)) {
      await add(
        {
          type: "Rehearsal",
          status: "Published",
          title: sectional,
          startsAt: at(monday, choir.sectional, "18:00"),
          endsAt: at(monday, choir.sectional, "20:00"),
          participationMode: "ResponseRequiredStrict",
          locationId: scania,
          locationText: "Room 3",
          organiserGroupId: sectionId
        },
        {
          targets: [{ groupId: sectionId }],
          extension: (eventId) => database.insert(rehearsal).values({ eventId, leaderUserId: leader ?? null })
        }
      )
    }

    const concert = `${choir.name} julkonsert`
    if (await missing(concert)) {
      await add(
        {
          type: "Concert",
          status: "Draft",
          title: concert,
          startsAt: at(monday, choir.concert, "19:00"),
          endsAt: at(monday, choir.concert, "21:00"),
          callTime: at(monday, choir.concert, "17:30"),
          participationMode: "ResponseRequiredStrict",
          organiserGroupId: choirId
        },
        { targets: [{ groupId: choirId }] }
      )
    }

    const extraRehearsal = `${choir.name} extra rehearsal`
    if (await missing(extraRehearsal)) {
      await add(
        {
          type: "Rehearsal",
          status: "Cancelled",
          title: extraRehearsal,
          startsAt: at(monday, choir.extraRehearsal, "10:00"),
          endsAt: at(monday, choir.extraRehearsal, "16:00"),
          participationMode: "ResponseRequiredStrict",
          locationId: scania,
          organiserGroupId: choirId
        },
        {
          targets: [{ groupId: choirId }],
          extension: (eventId) => database.insert(rehearsal).values({ eventId })
        }
      )
    }
  }

  if (await missing("Alumnikväll")) {
    await add(
      {
        type: "Gig",
        status: "Published",
        title: "Alumnikväll",
        startsAt: at(monday, 26, "17:00"),
        endsAt: at(monday, 26, "19:00"),
        callTime: at(monday, 26, "15:30"),
        respondBy: at(monday, 19, "23:59"),
        participationMode: "ResponseRequired",
        locationId: karhuset,
        organiserGroupId: gigmasteri
      },
      {
        targets: [{ groupId: gigGroup }],
        details: [
          ["Dress code", "Kavaj"],
          ["Bring", "Music folder and water"]
        ],
        extension: (eventId) =>
          database.insert(gig).values({
            eventId,
            responsibleUserId: responsible ?? leader ?? null,
            contactName: "Eva Berg",
            contactDetails: "eva.berg@example.com, 070-123 45 67"
          })
      }
    )
  }

  if (await missing("Höstsittning")) {
    await add(
      {
        type: "Social",
        status: "Published",
        title: "Höstsittning",
        startsAt: at(monday, 32, "18:00"),
        endsAt: at(monday, 33, "01:00"),
        respondBy: at(monday, 21, "23:59"),
        participationMode: "Registration",
        locationId: karhuset,
        organiserGroupId: sexmasteri
      },
      {
        details: [["Dress code", "Mörk kostym"]],
        extension: (eventId) =>
          database.insert(socialEvent).values({ eventId, costInfo: "200 kr incl. food, 150 kr for new members" })
      }
    )
  }

  if (await missing("Januarimöte")) {
    // No Targets: for everyone in CSK.
    await add({
      type: "Körmöte",
      status: "Published",
      title: "Januarimöte",
      startsAt: at(monday, 15, "18:30"),
      endsAt: at(monday, 15, "20:00"),
      participationMode: "ResponseRequired",
      locationId: scania
    })
  }

  if (await missing("Board room booking")) {
    await add({
      type: "Booking",
      status: "Published",
      title: "Board room booking",
      startsAt: at(monday, 3, "10:00"),
      endsAt: at(monday, 3, "12:00"),
      participationMode: "None",
      locationId: scania,
      organiserGroupId: board
    })
  }

  await seedResponses(database, gigGroup, monday)
  return { created }
}

async function seedResponses(database: Database, gigGroup: string, monday: string) {
  const reasons = new Map<string, string>()
  for (const label of ABSENCE_REASONS) reasons.set(label, await findOrCreateAbsenceReason(database, label))
  const kk = await requireGroup(database, "KK", GroupType.Choir)
  const [lucas, olof, maja] = await currentSingers(database, kk)
  const rehearsal = await eventTitled(database, "KK rehearsal")
  const answers = [
    lucas && { userId: lucas.id, answer: "No" as const, absenceReasonId: reasons.get("Exam") },
    olof && { userId: olof.id, answer: "Yes" as const },
    maja && { userId: maja.id, answer: "No" as const, reasonText: "Moving apartment" }
  ].flatMap((answer) => (answer ? [answer] : []))
  if (rehearsal && answers.length > 0) {
    await database
      .insert(eventResponse)
      .values(answers.map((answer) => ({ eventId: rehearsal, ...answer })))
      .onConflictDoNothing()
  }

  const gig = await eventTitled(database, "Alumnikväll")
  if (!lucas || !gig) return
  // The gig is for its gig group, so the singer joins it, in their own Voice, before answering.
  const [member] = await database
    .select({ id: directMembership.id })
    .from(directMembership)
    .where(
      and(
        eq(directMembership.userId, lucas.id),
        eq(directMembership.groupId, gigGroup),
        isNull(directMembership.endDate)
      )
    )
  if (!member) {
    await database
      .insert(directMembership)
      .values({ userId: lucas.id, groupId: gigGroup, startDate: monday, voice: lucas.voice })
  }
  await database.insert(eventResponse).values({ eventId: gig, userId: lucas.id, answer: "Maybe" }).onConflictDoNothing()
}

async function currentSingers(database: Database, choirId: string) {
  return database
    .select({ id: user.id, voice: directMembership.voice })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .innerJoin(user, eq(user.id, directMembership.userId))
    .where(
      and(
        eq(group.choirId, choirId),
        eq(group.type, GroupType.Section),
        isNull(directMembership.endDate),
        isNotNull(directMembership.voice),
        or(isNull(user.banned), eq(user.banned, false))
      )
    )
    .orderBy(user.createdAt, user.id)
    .limit(3)
}

async function findOrCreateAbsenceReason(database: Database, label: string) {
  const [found] = await database
    .select({ id: absenceReason.id })
    .from(absenceReason)
    .where(and(eq(absenceReason.label, label), eq(absenceReason.active, true)))
  if (found) return found.id
  const [created] = await database.insert(absenceReason).values({ label }).returning({ id: absenceReason.id })
  if (!created) throw new Error(`No Absence reason created for ${label}.`)
  return created.id
}

function term(date: string) {
  const [year, month] = date.split("-").map(Number) as [number, number]
  return month >= 8 ? `autumn ${year}` : `spring ${year}`
}

async function requireGroup(database: Database, name: string | null, type: GroupType, date?: string) {
  const [row] = await database
    .select({ id: group.id })
    .from(group)
    .where(
      and(
        eq(group.type, type),
        eq(group.active, true),
        name ? eq(group.name, name) : undefined,
        date ? eq(group.organisationYear, currentOrganisationYear(date)) : undefined
      )
    )
    .orderBy(asc(group.name))
    .limit(1)
  if (!row) {
    throw new Error(
      `No active ${name ?? type} group; run \`bun run ops org bootstrap --yes\` and \`bun run ops seed-groups --yes\` first.`
    )
  }
  return row.id
}

async function requireSection(database: Database, choirId: string, voice: string) {
  const [row] = await database
    .select({ id: group.id })
    .from(group)
    .innerJoin(section, eq(section.groupId, group.id))
    .where(and(eq(group.choirId, choirId), eq(section.voice, voice as typeof section.$inferSelect.voice)))
  if (!row) throw new Error("Reference Section is missing.")
  return row.id
}

async function findOrCreateGroup(database: Database, name: string, type: GroupType) {
  const [found] = await database
    .select({ id: group.id })
    .from(group)
    .where(and(eq(group.name, name), eq(group.active, true), isNull(group.choirId)))
  if (found) return found.id
  const [created] = await database.insert(group).values({ name, type }).returning({ id: group.id })
  if (!created) throw new Error(`No group created for ${name}.`)
  return created.id
}

async function findOrCreateLocation(database: Database, name: string, address: string) {
  const [found] = await database
    .select({ id: location.id })
    .from(location)
    .where(and(eq(location.name, name), eq(location.active, true)))
  if (found) return found.id
  const [created] = await database.insert(location).values({ name, address }).returning({ id: location.id })
  if (!created) throw new Error(`No Location created for ${name}.`)
  return created.id
}

async function activeUsers(database: Database) {
  const rows = await database
    .select({ id: user.id })
    .from(user)
    .where(or(isNull(user.banned), eq(user.banned, false)))
    .orderBy(user.createdAt)
    .limit(2)
  return rows.map(({ id }) => id)
}

async function eventTitled(database: Database, title: string) {
  const [row] = await database
    .select({ id: event.id })
    .from(event)
    .where(eq(event.title, title))
    .orderBy(asc(event.startsAt))
    .limit(1)
  return row?.id
}

/** Seeds and says what was added. */
export async function runSeedEvents(database: Db) {
  const { created } = await seedEvents(database)
  console.log(created.length > 0 ? `Created Events: ${created.join(", ")}` : "Example Events already exist.")
}

if (import.meta.main) await runSeed("seed-events", runSeedEvents)
