import { afterAll, describe, expect, test } from "bun:test"
import { eq, sql } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import {
  absenceReason,
  event,
  eventAttendance,
  eventDetail,
  eventResponse,
  eventTarget,
  gig,
  rehearsal,
  socialEvent
} from "@/core/db/schema/events"
import { group } from "@/core/db/schema/org-structure"
import { bootstrapOrgStructure } from "@/features/org-structure/defaults"
import { createTestDatabase } from "../../../test/database"
import { seedEvents } from "./events"
import { seedGroups } from "./groups"

const database = await createTestDatabase()

describe.skipIf(!database)("seedEvents", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())

  test("refuses to run before the example groups exist", async () => {
    await expect(seedEvents(t.db)).rejects.toThrow("bun run ops seed-groups")
  })

  test("writes the scheme's examples, keeping the Events rules, once", async () => {
    await bootstrapOrgStructure(t.db, "2026-10-18")
    // Three singers in each Choir, to answer.
    await t.db.insert(user).values(
      Array.from({ length: 9 }, (_, index) => ({
        id: `singer-${index}`,
        name: `Singer ${index}`,
        email: `singer-${index}@example.com`,
        createdAt: new Date(Date.UTC(2026, 0, 1 + index))
      }))
    )
    await seedGroups(t.db)

    // A Sunday: the examples start from the next Monday, 19 October.
    const { created } = await seedEvents(t.db, "2026-10-18")
    expect(created).toEqual(
      expect.arrayContaining([
        ...["KK", "MK", "DK"].flatMap((choir) => [
          `${choir}-repetition`,
          `${choir}:s höstkonsert`,
          `${choir}:s extrarepetition`
        ]),
        ...["KKB", "MKT1", "DKS1"].map((section) => `${section} stämrep`),
        "Alumnikväll",
        "CSK:s julkonsert",
        "Lunchkonsert i Kårhuset",
        "Bastukalas",
        "Åttiotalssittning",
        "Ost- och vinprovning",
        "Spelkväll",
        "Kubbturnering",
        "Januarimötet",
        "Decembermötet",
        "Förbrödringsgasken",
        "Julkalaset",
        "Sångarfestivalen",
        "Vårbalen",
        "MK:s rephelg",
        "Turnérep",
        "Luciamorgon i Kårhuset",
        "Mösspåtagning på Valborg",
        "Julpubben",
        "Sillfrukost"
      ])
    )

    const events = await t.db.select().from(event)
    const statuses = events.map(({ status }) => status)
    // Each Choir has its own concert, Cancelled extra rehearsal and weekly rehearsal series. Kubbturnering
    // is Cancelled too.
    expect(statuses.filter((status) => status === "Draft")).toHaveLength(2)
    expect(statuses.filter((status) => status === "Cancelled")).toHaveLength(4)
    const series = events.filter(({ seriesId }) => seriesId !== null)
    expect(new Set(series.map(({ seriesId }) => seriesId)).size).toBe(3)
    expect(series).toHaveLength(24)

    // Every Rehearsal, Gig and Social has its extension row, and no other type does.
    const [rehearsals, gigs, socials] = await Promise.all([
      t.db.select().from(rehearsal),
      t.db.select().from(gig),
      t.db.select().from(socialEvent)
    ])
    expect(rehearsals).toHaveLength(events.filter(({ type }) => type === "Rehearsal").length)
    expect(gigs).toHaveLength(events.filter(({ type }) => type === "Gig").length)
    expect(socials).toHaveLength(events.filter(({ type }) => type === "Social").length)

    const [first] = await t.db
      .select({ local: sql<string>`to_char(${event.startsAt} AT TIME ZONE 'Europe/Stockholm', 'YYYY-MM-DD HH24:MI')` })
      .from(event)
      .where(eq(event.title, "KK-repetition"))
      .orderBy(event.startsAt)
      .limit(1)
    // Four weeks of rehearsals before the next Monday, and four after it.
    expect(first?.local).toBe("2026-09-24 18:30")

    const [korMote] = events.filter(({ type }) => type === "Körmöte")
    expect(
      await t.db
        .select()
        .from(eventTarget)
        .where(eq(eventTarget.eventId, korMote?.id as string))
    ).toEqual([])
    const [alumnikvall] = events.filter(({ title }) => title === "Alumnikväll")
    const targets = await t.db
      .select({ name: group.name })
      .from(eventTarget)
      .innerJoin(group, eq(eventTarget.groupId, group.id))
      .where(eq(eventTarget.eventId, alumnikvall?.id as string))
    expect(targets).toEqual([{ name: "Arvika" }])
    const details = await t.db
      .select({ label: eventDetail.label })
      .from(eventDetail)
      .where(eq(eventDetail.eventId, alumnikvall?.id as string))
      .orderBy(eventDetail.sortOrder)
    expect(details.map(({ label }) => label)).toEqual(["Klädkod", "Ta med"])

    expect((await t.db.select().from(absenceReason)).map(({ label }) => label).sort()).toEqual([
      "Bortrest",
      "Jobb",
      "Sjuk",
      "Tenta"
    ])
    const now = new Date("2026-10-18T12:00:00Z")
    const responses = await t.db.select().from(eventResponse)
    const attendance = await t.db.select().from(eventAttendance)
    expect(responses.length).toBeGreaterThan(0)
    expect(responses.every(({ respondedAt }) => respondedAt <= now)).toBe(true)
    const past = new Set(events.filter(({ startsAt }) => startsAt < now).map(({ id }) => id))
    expect(attendance.length).toBeGreaterThan(0)
    expect(attendance.every(({ eventId }) => past.has(eventId))).toBe(true)
    expect(
      attendance.every(({ eventId }) =>
        events.some(({ id, type }) => id === eventId && (type === "Rehearsal" || type === "Concert"))
      )
    ).toBe(true)
    expect(events.filter(({ type }) => type === "Rephelg")).toHaveLength(3)

    expect(await seedEvents(t.db, "2026-10-18")).toEqual({ created: [] })
    expect(await t.db.select().from(eventResponse)).toEqual(responses)
    expect(await t.db.select().from(eventAttendance)).toEqual(attendance)
  })
})
