import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { insertMemberships } from "@test/memberships"
import {
  currentOrganisationYear,
  GROUP_POLICIES,
  GroupType,
  hasExplicitGroupName,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import type { EventResult } from "@csk-hub/shared/features/events/model"
import { eq } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import { choir, group, positionAppointment, section } from "@/core/db/schema/org-structure"
import { createTestDatabase, type TestDatabase } from "@test/database"
import type { EventInput } from "./events"

/**
 * A migrated throwaway database, or undefined without Postgres. Events only point at groups, so
 * the groups the tests name are written directly rather than through the org-structure module,
 * which this feature reaches only through its entrypoint.
 */
export async function createEventsTestDatabase() {
  const database = await createTestDatabase()
  if (!database) return undefined
  return fixture(database)
}

function fixture(database: TestDatabase) {
  const { db } = database
  return {
    ...database,

    async user(name = "Singer") {
      const id = crypto.randomUUID()
      await db.insert(user).values({ id, name, email: `${id}@example.com` })
      return id
    },

    /** A new Choir group, named uniquely unless a name is given. */
    async choir(name = uniqueName("choir")) {
      const [row] = await db.insert(group).values({ name, type: GroupType.Choir }).returning({ id: group.id })
      if (!row) throw new Error("No Choir created.")
      await db.insert(choir).values({ groupId: row.id })
      return row.id
    },

    /** A Section needs its Choir. An annual Group is this year's, unless `year` says otherwise. */
    async group(
      type: Exclude<GroupType, typeof GroupType.Choir>,
      choirId: string | null = null,
      year = currentOrganisationYear(stockholmToday())
    ) {
      const [row] = await db
        .insert(group)
        .values({
          name: hasExplicitGroupName(type as GroupType) ? uniqueName(type) : null,
          type: type as GroupType,
          choirId,
          organisationYear: GROUP_POLICIES[type as GroupType].lifetime === "annual" ? year : null
        })
        .returning({ id: group.id })
      if (!row) throw new Error("No group created.")
      if (type === GroupType.Section) await db.insert(section).values({ groupId: row.id, voice: "B" })
      return row.id
    },

    /** A valid contextual appointment, with independent singing where required. */
    async representative(userId: string, groupId: string) {
      const [context] = await db.select().from(group).where(eq(group.id, groupId))
      if (!context) throw new Error("Missing Group")
      const annual = context.type === GroupType.Board
      if (!annual)
        await insertMemberships(db, {
          userId,
          groupId,
          startDate: "2020-01-01",
          voice: context.type === GroupType.GigGroup ? "B1" : null
        })
      const [appointment] = await db
        .insert(positionAppointment)
        .values({
          userId,
          contextGroupId: groupId,
          positionCode: annual
            ? PositionCode.Chair
            : context.type === GroupType.Choir
              ? PositionCode.Conductor
              : PositionCode.GigLeader,
          organisationYear: annual ? context.organisationYear : null,
          ...(annual
            ? organisationYearPeriod(context.organisationYear as number)
            : { startDate: "2020-01-01", endDate: null })
        })
        .returning()
      if (!appointment) throw new Error("No appointment created")
      return appointment.id
    },

    /** This year's Board. There is only one, so the tests of a file share it. */
    async board() {
      const [board] = await db.select({ id: group.id }).from(group).where(eq(group.type, GroupType.Board))
      return board?.id ?? this.group(GroupType.Board)
    },

    async appointForYear(userId: string, groupId: string, positionCode: PositionCode) {
      const organisationYear = currentOrganisationYear(stockholmToday())
      await db.insert(positionAppointment).values({
        userId,
        contextGroupId: groupId,
        positionCode,
        organisationYear,
        ...organisationYearPeriod(organisationYear)
      })
    },

    /** An ordinary Member of the Group, a Helper in a committee. */
    async member(
      userId: string,
      groupId: string,
      period = { startDate: "2020-01-01", endDate: null as string | null }
    ) {
      await insertMemberships(db, { userId, groupId, ...period })
    },

    async archiveGroup(groupId: string) {
      await db.update(group).set({ active: false }).where(eq(group.id, groupId))
    }
  }
}

export type EventsTestDatabase = ReturnType<typeof fixture>

export function eventInput(overrides: Partial<EventInput> = {}): EventInput {
  return {
    type: "Meeting",
    title: "Styrelsemöte",
    schedule: {
      allDay: false,
      startsAt: new Date("2026-11-03T17:00:00Z"),
      endsAt: new Date("2026-11-03T19:00:00Z")
    },
    audienceMembership: EVERY_STATUS,
    visibility: NOBODY_ELSE,
    audienceAll: !overrides.targets?.length,
    ...overrides
  }
}

export function expectSuccess<T>(result: EventResult<T>): T {
  if (!result.success) throw new Error(`Expected success, got violation "${result.error}".`)
  return result.data
}

export function uniqueName(prefix: string) {
  return `${prefix} ${crypto.randomUUID().slice(0, 8)}`
}
