#!/usr/bin/env bun
import { ACTIVE_ONLY, EVERY_STATUS, visibleToChoirs } from "@csk-hub/shared/shared/visibility"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import { eventDocument } from "@csk-hub/shared/features/events/event-document"
import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import { currentOrganisationYear, GroupType } from "@csk-hub/shared/core/org-structure"
import { and, asc, eq, isNull, or, type SQL, sql } from "drizzle-orm"
import type { PgInsertValue } from "drizzle-orm/pg-core"
import type { Database } from "@/core/db"
import type { Db } from "@/core/db/client"
import { user } from "@/core/db/schema/auth"
import {
  event,
  eventDetail,
  eventSeries,
  eventTarget,
  gig,
  location,
  rehearsal,
  socialEvent
} from "@/core/db/schema/events"
import { group, section } from "@/core/db/schema/org-structure"
import { seedParticipation } from "./event-participation"
import { addRegistrationQuestions, LIMITED_EVENTS, PARTY_QUESTIONS } from "./event-registrations"
import { accountId } from "./accounts"
import { CURRENT_MEMBERS, seedId } from "./data"
import { demoMention, demoPostLink, linkNode, paragraph, textNode } from "./references"
import { runSeed } from "./run"

/**
 * Writes the tables directly and keeps the Events rules by hand: every Rehearsal, Gig and Social has
 * its extension row, the Participation mode is the type's default, and the database turns Stockholm wall-clock times into instants. Needs the example groups.
 */

// Column values may be SQL, so the database can read Stockholm wall-clock times.
type EventValues = Omit<PgInsertValue<typeof event>, "audienceAll"> & { title: string }

const PAST_WEEKS = 4
const COMING_WEEKS = 4

const CHOIRS = [
  {
    name: "KK",
    section: "KKB",
    rehearsal: { day: 3, start: "18:30", end: "21:00" },
    sectional: 7,
    extraRehearsal: 12,
    concertStatus: "Published"
  },
  {
    name: "MK",
    section: "MKT1",
    rehearsal: { day: 1, start: "18:15", end: "20:15" },
    sectional: 9,
    extraRehearsal: 13,
    concertStatus: "Draft"
  },
  {
    name: "DK",
    section: "DKS1",
    rehearsal: { day: 2, start: "18:15", end: "20:15" },
    sectional: 11,
    extraRehearsal: 19,
    concertStatus: "Draft"
  }
] as const

function at(from: string, days: number, time: string): SQL<Date> {
  return sql<Date>`(${`${addDays(from, days)} ${time}`}::timestamp AT TIME ZONE ${timeZone})`
}

// Every run lays its week out the same way.
function nextMonday(date: string) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
  return addDays(date, weekday === 1 ? 7 : (8 - weekday) % 7)
}

/**
 * Safe to run again: an example whose title already exists is left as it is, as is the series. One
 * transaction, so a refused run leaves nothing behind.
 */
export function seedEvents(database: Database, from = stockholmToday()) {
  return database.transaction(async (tx) => seed(tx, nextMonday(from), new Date(`${from}T12:00:00Z`)))
}

async function seed(database: Database, monday: string, now: Date) {
  // One at a time: a transaction is one connection.
  const gigmasteri = await requireGroup(database, null, GroupType.GigCommittee, monday)
  const sexmasteri = await requireGroup(database, null, GroupType.SocialCommittee, monday)
  const konsertmasteri = await requireGroup(database, null, GroupType.ConcertCommittee, monday)
  const board = await requireGroup(database, null, GroupType.Board, monday)
  const year = currentOrganisationYear(monday)
  const inYear = (month: number, day: number) =>
    `${month >= 7 ? year : year + 1}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
  const gigGroup = await requireGroup(database, "Arvika", GroupType.GigGroup)
  const scania = await findOrCreateLocation(database, "Scania", "Chalmersplatsen 1, Göteborg")
  const karrestaurangen = await findOrCreateLocation(database, "Kårrestaurangen", "Chalmersplatsen 1, Göteborg")
  const klok = await findOrCreateLocation(database, "Klok", "Chalmersplatsen 1, Göteborg")
  const karhuset = await findOrCreateLocation(database, "Kårhuset", "Chalmersplatsen 1, Göteborg")
  const [leader, responsible] = await activeUsers(database)
  const created: { id: string; title: string }[] = []

  const add = async (
    values: EventValues,
    parts: {
      targets?: { groupId: string }[]
      details?: [string, string][]
      extension?: (eventId: string) => Promise<unknown>
    } = {}
  ) => {
    const [row] = await database
      .insert(event)
      .values({
        ...values,
        audienceMembership: values.audienceMembership ?? CURRENT_MEMBERS,
        audienceAll: !parts.targets?.length
      })
      .returning({ id: event.id })
    if (!row) throw new Error(`No Event created for ${values.title}.`)
    await parts.extension?.(row.id)
    if (parts.targets?.length) {
      await database.insert(eventTarget).values(parts.targets.map(({ groupId }) => ({ eventId: row.id, groupId })))
    }
    if (parts.details?.length) {
      await database
        .insert(eventDetail)
        .values(parts.details.map(([label, value], sortOrder) => ({ eventId: row.id, label, value, sortOrder })))
    }
    created.push({ id: row.id, title: values.title })
    return row.id
  }
  const missing = async (title: string) => !(await eventTitled(database, title))

  for (const choir of CHOIRS) {
    const choirId = await requireGroup(database, choir.name, GroupType.Choir)
    const sectionId = await requireSection(database, choirId, choir.section.slice(choir.name.length))

    const seriesName = `${choir.name}:s repetitioner, ${term(monday)}`
    const [series] = await database.select().from(eventSeries).where(eq(eventSeries.name, seriesName))
    if (!series) {
      const [newSeries] = await database.insert(eventSeries).values({ name: seriesName }).returning()
      if (!newSeries) throw new Error("No series created.")
      for (let week = -PAST_WEEKS; week < COMING_WEEKS; week++) {
        await add(
          {
            type: "Rehearsal",
            status: "Published",
            title: `${choir.name}-repetition`,
            startsAt: at(monday, choir.rehearsal.day + 7 * week, choir.rehearsal.start),
            endsAt: at(monday, choir.rehearsal.day + 7 * week, choir.rehearsal.end),
            participationMode: "ResponseRequiredStrict",
            locationId: week % 4 === 1 ? karrestaurangen : scania,
            organiserGroupId: choirId,
            audienceMembership: ACTIVE_ONLY,
            visibility: visibleToChoirs([choir.name]),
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
          locationText: "Rum 3",
          organiserGroupId: sectionId
        },
        {
          targets: [{ groupId: sectionId }],
          extension: (eventId) => database.insert(rehearsal).values({ eventId, leaderUserId: leader ?? null })
        }
      )
    }

    const autumn = inYear(10, 23 + (choir.name === "MK" ? 0 : choir.name === "DK" ? 1 : 2))
    const spring = inYear(5, 21 + (choir.name === "MK" ? 0 : choir.name === "DK" ? 1 : 2))
    const concertDate = autumn >= monday ? autumn : spring
    const concert = `${choir.name}:s ${concertDate === autumn ? "höst" : "vår"}konsert`
    if (await missing(concert)) {
      await add(
        {
          type: "Concert",
          status: choir.concertStatus,
          title: concert,
          startsAt: at(concertDate, 0, "19:00"),
          endsAt: at(concertDate, 0, "21:00"),
          callTime: at(concertDate, 0, "17:30"),
          participationMode: "ResponseRequiredStrict",
          organiserGroupId: choirId
        },
        { targets: [{ groupId: choirId }] }
      )
    }

    const extraRehearsal = `${choir.name}:s extrarepetition`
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
        visibility: { csk: true, choirs: [], ...CURRENT_MEMBERS },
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
          ["Klädkod", "Kavaj"],
          ["Ta med", "Notpärm och vatten"]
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

  for (const [title, day, starts, ends, dress] of [
    ["Luciamorgon i Kårhuset", inYear(12, 13), "08:00", "08:30", "Lucialinne eller mörk klädsel"],
    ["Mösspåtagning på Valborg", inYear(4, 30), "15:00", "15:30", "Studentmössa"]
  ] as const) {
    if (await missing(title)) {
      await add(
        {
          type: "Gig",
          status: "Published",
          title,
          startsAt: at(day, 0, starts),
          endsAt: at(day, 0, ends),
          respondBy: at(day, -10, "23:59"),
          participationMode: "ResponseRequired",
          locationId: karhuset,
          organiserGroupId: gigmasteri
        },
        {
          details: [["Klädkod", dress]],
          extension: (eventId) => database.insert(gig).values({ eventId, responsibleUserId: responsible ?? null })
        }
      )
    }
  }

  const jointConcert = "CSK:s julkonsert"
  const christmasDay = inYear(12, 25)
  const adventSunday = addDays(christmasDay, -(new Date(`${christmasDay}T00:00:00Z`).getUTCDay() || 7) - 21)
  const christmasConcert = addDays(adventSunday, -1)
  if (await missing(jointConcert)) {
    const contact = await demoMention(database, accountId("konsertmastare"))
    const rehearsalInfo = await demoPostLink(database, seedId("post:Gemensam repetition inför höstkonserten"))
    const description = eventDocument.normalize({
      type: "doc",
      content: [
        paragraph(textNode("Tre körer samlas för årets gemensamma julkonsert.")),
        ...(contact ? [paragraph(textNode("Frågor om scen eller samling? Kontakta "), contact, textNode("."))] : []),
        ...(rehearsalInfo ? [paragraph(linkNode(rehearsalInfo, rehearsalInfo))] : [])
      ]
    })
    await add(
      {
        type: "Concert",
        status: "Published",
        title: jointConcert,
        description,
        startsAt: at(christmasConcert, 0, "18:00"),
        endsAt: at(christmasConcert, 0, "20:00"),
        callTime: at(christmasConcert, 0, "15:00"),
        respondBy: at(christmasConcert, -21, "23:59"),
        participationMode: "ResponseRequiredStrict",
        locationText: "Domkyrkan",
        organiserGroupId: konsertmasteri
      },
      { details: [["Klädkod", "Svart med röd detalj"]] }
    )
  }

  if (await missing("Helkörsrep inför julkonserten")) {
    await add(
      {
        type: "Rehearsal",
        status: "Published",
        title: "Helkörsrep inför julkonserten",
        startsAt: at(christmasConcert, -7, "10:00"),
        endsAt: at(christmasConcert, -7, "13:00"),
        participationMode: "ResponseRequiredStrict",
        locationId: karrestaurangen,
        organiserGroupId: board
      },
      { extension: (eventId) => database.insert(rehearsal).values({ eventId }) }
    )
  }

  const parties = [
    { name: "Förbrödringsgasken", day: inYear(9, 26), start: "18:00", end: "01:00", overnight: true, host: 0 },
    { name: "Julkalaset", day: inYear(12, 12), start: "18:00", end: "01:00", overnight: true, host: 1 },
    { name: "Sångarfestivalen", day: inYear(2, 7), start: "18:00", end: "01:00", overnight: true, host: 2 },
    { name: "Vårbalen", day: inYear(5, 30), start: "18:00", end: "01:00", overnight: true, host: 3 },
    { name: "Julpubben", day: christmasConcert, start: "21:00", end: "01:00", overnight: true, host: null },
    { name: "Sillfrukost", day: inYear(4, 30), start: "09:00", end: "11:00", overnight: false, host: null },
    {
      name: "Jubileumsfesten",
      day: inYear(4, 18),
      start: "17:00",
      end: "01:00",
      overnight: true,
      host: null,
      audienceMembership: EVERY_STATUS
    }
  ]
  const hostOrder = ["MK", "KK", "DK"]
  for (const { name, day, start, end, overnight, host, audienceMembership } of parties) {
    if (await missing(name)) {
      // An illustrative rotating host schedule for the four big parties, not a real programme.
      const organiserGroupId =
        host === null
          ? sexmasteri
          : await requireGroup(database, hostOrder[(year + host) % hostOrder.length] ?? "MK", GroupType.Choir)
      const ballInfo =
        name === "Vårbalen"
          ? await demoPostLink(database, seedId("post:Festgrupperna planerar terminsavslutningen"))
          : undefined
      const description = ballInfo
        ? eventDocument.normalize({
            type: "doc",
            content: [paragraph(textNode("Vill du hjälpa till? Se "), linkNode(ballInfo, ballInfo), textNode("."))]
          })
        : undefined
      await add(
        {
          type: "Social",
          status: "Published",
          title: name,
          description,
          startsAt: at(day, 0, start),
          endsAt: at(day, overnight ? 1 : 0, end),
          respondBy: at(day, -10, "23:59"),
          participationMode: "Registration",
          locationId: karhuset,
          organiserGroupId,
          audienceMembership
        },
        {
          extension: async (eventId) => {
            await database.insert(socialEvent).values({ eventId, costInfo: "200 kr inklusive mat" })
            await addRegistrationQuestions(database, eventId, PARTY_QUESTIONS)
          }
        }
      )
    }
  }

  for (const [name, day] of [
    ["Januarimötet", inYear(10, 20)],
    ["Decembermötet", inYear(5, 20)]
  ] as const) {
    if (await missing(name)) {
      await add({
        type: "Körmöte",
        status: "Published",
        title: name,
        startsAt: at(day, 0, "18:30"),
        endsAt: at(day, 0, "21:00"),
        participationMode: "ResponseRequired",
        locationId: scania,
        organiserGroupId: board
      })
    }
  }

  for (const [name, choirName, day] of [
    ["MK:s rephelg", "MK", inYear(10, 31)],
    ["DK:s rephelg", "DK", inYear(11, 7)],
    ["KK:s rephelg", "KK", inYear(11, 14)]
  ] as const) {
    if (await missing(name)) {
      const choirId = await requireGroup(database, choirName, GroupType.Choir)
      await add(
        {
          type: "Rephelg",
          status: "Published",
          title: name,
          startsAt: at(day, 0, "09:00"),
          endsAt: at(day, 1, "16:00"),
          respondBy: at(day, -14, "23:59"),
          participationMode: "Registration",
          organiserGroupId: choirId,
          locationText: "Repetitionsgården"
        },
        {
          targets: [{ groupId: choirId }],
          extension: (eventId) => addRegistrationQuestions(database, eventId, PARTY_QUESTIONS)
        }
      )
    }
  }

  if (await missing("Turnérep")) {
    await add(
      {
        type: "Rehearsal",
        status: "Published",
        title: "Turnérep",
        startsAt: at(inYear(3, 14), 0, "10:00"),
        endsAt: at(inYear(3, 14), 0, "13:00"),
        participationMode: "ResponseRequired",
        locationId: scania,
        organiserGroupId: board
      },
      { extension: (eventId) => database.insert(rehearsal).values({ eventId }) }
    )
  }

  const pastConcert = "Lunchkonsert i Kårhuset"
  if (await missing(pastConcert)) {
    await add({
      type: "Concert",
      status: "Published",
      title: pastConcert,
      startsAt: at(monday, -16, "12:00"),
      endsAt: at(monday, -16, "13:00"),
      callTime: at(monday, -16, "10:30"),
      respondBy: at(monday, -23, "23:59"),
      participationMode: "ResponseRequiredStrict",
      locationId: karhuset,
      organiserGroupId: konsertmasteri
    })
  }

  const sittning = "Bastukalas"
  if (await missing(sittning)) {
    await add(
      {
        type: "Social",
        status: "Published",
        title: sittning,
        startsAt: at(monday, 32, "18:00"),
        endsAt: at(monday, 33, "01:00"),
        respondBy: at(monday, 21, "23:59"),
        participationMode: "Registration",
        locationId: karhuset,
        organiserGroupId: sexmasteri
      },
      {
        details: [["Klädkod", "Mörk kostym"]],
        extension: async (eventId) => {
          await database.insert(socialEvent).values({ eventId, costInfo: "200 kr med mat, 150 kr för nya medlemmar" })
          await addRegistrationQuestions(database, eventId, PARTY_QUESTIONS)
        }
      }
    )
  }

  for (const { title, day, respondByDay, capacity, costInfo, questions } of LIMITED_EVENTS) {
    if (await missing(title)) {
      await add(
        {
          type: "Social",
          status: "Published",
          title,
          startsAt: at(monday, day, "18:00"),
          endsAt: at(monday, day, "23:00"),
          respondBy: respondByDay === null ? null : at(monday, respondByDay, "23:59"),
          participationMode: "Registration",
          registrationCapacity: capacity,
          locationId: karhuset,
          organiserGroupId: sexmasteri
        },
        {
          extension: async (eventId) => {
            await database.insert(socialEvent).values({ eventId, costInfo })
            await addRegistrationQuestions(database, eventId, questions)
          }
        }
      )
    }
  }

  if (await missing("Scania bokat för Styret")) {
    await add({
      type: "Booking",
      status: "Published",
      title: "Scania bokat för Styret",
      startsAt: at(monday, 3, "10:00"),
      endsAt: at(monday, 3, "12:00"),
      participationMode: "None",
      locationId: scania,
      organiserGroupId: board
    })
  }

  if (await missing("Klok bokat för styret")) {
    await add(
      {
        type: "Booking",
        status: "Published",
        title: "Klok bokat för styret",
        startsAt: at(monday, 9, "17:00"),
        endsAt: at(monday, 9, "18:30"),
        participationMode: "None",
        locationId: klok,
        organiserGroupId: board
      },
      { targets: [{ groupId: board }] }
    )
  }

  await seedParticipation(
    database,
    created.map(({ id }) => id),
    now
  )
  return { created: created.map(({ title }) => title) }
}

function term(date: string) {
  const [year, month] = date.split("-").map(Number) as [number, number]
  return month >= 8 ? `hösten ${year}` : `våren ${year}`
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
