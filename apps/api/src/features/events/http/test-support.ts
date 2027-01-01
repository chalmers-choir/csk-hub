import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import { insertMemberships } from "@test/memberships"
import { createApiHarness } from "@test/api"
import { createEvent, type EventInput } from "../events"
import { changeEventStatus } from "../lifecycle"
import { type EventsTestDatabase, expectSuccess, uniqueName } from "../test-support"

// A whole week ahead, so every weekday has a date in range.
export const firstDay = addDays(stockholmToday(), 7)
export const lastDay = addDays(stockholmToday(), 27)
const inAWeek = `${firstDay}T18:00`

/** The API over the test database, with what the Event route tests share. */
export function createEventsApi(t: EventsTestDatabase) {
  const h = createApiHarness(t)

  async function json(response: Response) {
    return (await response.json()) as Record<string, unknown> & { code?: string }
  }
  async function joining(userId: string, groupId: string) {
    await insertMemberships(t.db, { userId, groupId, startDate: "2020-01-01" })
  }
  // There is one Board group a year, and one Chair in it, so the suite shares its Board member.
  let chair: Awaited<ReturnType<typeof h.signedIn>> | undefined
  async function boardMember() {
    if (!chair) {
      chair = await h.signedIn({ name: "Board member" })
      await t.representative(chair.member.id, await t.group("board"))
    }
    return chair
  }
  /** An Event straight through the module, Published unless asked otherwise. */
  async function stored(input: Partial<EventInput> & { seriesId?: string; createdBy?: string } = {}, publish = true) {
    const starts = new Date(Date.now() + 7 * 24 * 3600_000)
    const created = expectSuccess(
      await createEvent(t.db, {
        type: "Meeting",
        title: uniqueName("Meeting"),
        schedule: { allDay: false, startsAt: starts, endsAt: new Date(starts.getTime() + 2 * 3600_000) },
        createdBy: null,
        audienceMembership: EVERY_STATUS,
        visibility: NOBODY_ELSE,
        audienceAll: !input.targets?.length,
        ...input
      })
    )
    if (publish) expectSuccess(await changeEventStatus(t.db, { eventId: created.id, status: "Published" }))
    return created.id
  }
  /** The Event form's request body, as the web app's `eventBody` sends it. */
  function form(overrides: Record<string, unknown> = {}) {
    return {
      type: "Meeting",
      title: uniqueName("Planning"),
      description: null,
      schedule: { allDay: false, startsAt: inAWeek, endsAt: `${firstDay}T20:00` },
      participationMode: "None",
      rehearsal: {},
      gig: {},
      social: {},
      audienceMembership: EVERY_STATUS,
      visibility: NOBODY_ELSE,
      audienceAll: !(overrides.targets as unknown[] | undefined)?.length,
      targets: [],
      details: [],
      ...overrides
    }
  }

  return { h, json, joining, boardMember, stored, form }
}
