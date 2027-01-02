import { describe, expect, test } from "bun:test"
import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { AudienceMembership } from "./event-audience"
import type { AttendanceEventAttributes, PermissionContext } from "./model"
import { evaluatePermission } from "./policy-registry"

const starts = new Date("2026-12-14T17:00:00Z")
const ends = new Date("2026-12-14T19:00:00Z")
const dayAfter = new Date("2026-12-15T10:00:00Z")
const weekAfter = new Date("2026-12-21T19:00:00Z")

const rehearsal: AttendanceEventAttributes = {
  id: "rehearsal",
  type: "Rehearsal",
  status: "Published",
  participationMode: "ResponseRequiredStrict",
  organiserGroupId: null,
  createdBy: null,
  startsAt: starts,
  endsAt: ends,
  audienceAll: false,
  audienceMembership: EVERY_STATUS,
  visibility: NOBODY_ELSE
}
const choir: AudienceMembership = {
  groupId: "choir-a",
  groupType: GroupType.Choir,
  choirId: null,
  voice: null,
  startDate: "2026-01-01",
  endDate: null
}
/** The singer left this Section the day after the rehearsal. */
const section: AudienceMembership = {
  groupId: "section-a",
  groupType: GroupType.Section,
  choirId: "choir-a",
  voice: "B1",
  startDate: "2026-01-01",
  endDate: "2026-12-15"
}
const targetChoir = (groupId: string) => [{ groupId, groupType: GroupType.Choir }]

describe("reporting your own attendance", () => {
  const canReport = (changes: Partial<PermissionContext["attendance.reportOwn"]>) =>
    evaluatePermission(
      { userId: "singer", isAdmin: false },
      {
        action: "attendance.reportOwn",
        context: {
          event: rehearsal,
          targets: targetChoir("choir-a"),
          member: { memberships: [choir, section], associationPeriods: [] },
          holdsPlace: false,
          ownRecord: null,
          now: dayAfter,
          ...changes
        }
      }
    )

  test("is open from the end of the Event and for a week", () => {
    expect(canReport({ now: starts })).toBe(false)
    expect(canReport({ now: ends })).toBe(true)
    expect(canReport({ now: weekAfter })).toBe(false)
  })

  test("may change your own report, but not what someone else recorded", () => {
    expect(canReport({ ownRecord: { recordedBy: "singer" } })).toBe(true)
    expect(canReport({ ownRecord: { recordedBy: "parent" } })).toBe(false)
    expect(canReport({ ownRecord: { recordedBy: null } })).toBe(false)
  })

  test("is for the Audience of an Event that took place", () => {
    expect(canReport({ member: { memberships: [], associationPeriods: [] } })).toBe(false)
    expect(canReport({ event: { ...rehearsal, status: "Cancelled" } })).toBe(false)
  })

  test("is open to others who came to an Event that everyone may see", () => {
    const member = {
      memberships: [],
      associationPeriods: [{ status: "active" as const, startDate: "2026-01-01", endDate: null }]
    }
    const visibleToAll = { ...rehearsal, visibility: { ...EVERY_STATUS, csk: true, choirs: [] } }
    expect(canReport({ member, event: visibleToAll })).toBe(true)
  })

  test("stays open to someone who kept their place after losing access", () => {
    expect(canReport({ member: { memberships: [], associationPeriods: [] }, holdsPlace: true })).toBe(true)
  })
})

describe("a Stämförälder and their Section's attendance", () => {
  const sectionParent = {
    userId: "parent",
    contextGroupId: "section-a",
    positionCode: PositionCode.SectionParent,
    startDate: "2026-01-01",
    endDate: null
  } as const
  const sectionGroup = {
    id: "section-a",
    type: GroupType.Section,
    active: true,
    organisationYear: null
  } as const
  const context: PermissionContext["attendance.record"] = {
    event: rehearsal,
    targets: targetChoir("choir-a"),
    group: null,
    groups: [sectionGroup],
    memberships: [],
    positionAppointments: [sectionParent],
    member: { memberships: [choir, section], associationPeriods: [] },
    holdsPlace: false,
    now: dayAfter
  }
  const can = (action: "attendance.view" | "attendance.record", changes: Partial<typeof context> = {}) =>
    evaluatePermission({ userId: "parent", isAdmin: false }, { action, context: { ...context, ...changes } })
  const canRecord = (changes: Partial<typeof context>) => can("attendance.record", changes)

  test("records it from the start of a rehearsal or concert, also for a singer who has left since", () => {
    expect(canRecord({ now: starts })).toBe(true)
    expect(canRecord({ now: dayAfter })).toBe(true)
    expect(canRecord({ event: { ...rehearsal, type: "Concert", audienceAll: true }, targets: [] })).toBe(true)
    expect(canRecord({ event: { ...rehearsal, type: "Social" } })).toBe(false)
  })

  test("still sees it, but can't change it, once the Event is cancelled", () => {
    const cancelled = { event: { ...rehearsal, status: "Cancelled" as const } }
    expect(can("attendance.view", cancelled)).toBe(true)
    expect(can("attendance.record", cancelled)).toBe(false)
  })

  test("needs a current appointment to an active Section", () => {
    expect(canRecord({ positionAppointments: [{ ...sectionParent, endDate: "2026-12-15" }] })).toBe(false)
    expect(canRecord({ groups: [{ ...sectionGroup, active: false }] })).toBe(false)
  })

  test("reaches no other Section and no Event for another Choir", () => {
    expect(
      canRecord({
        member: { memberships: [choir, { ...section, groupId: "section-b" }], associationPeriods: [] }
      })
    ).toBe(false)
    expect(canRecord({ targets: targetChoir("choir-b") })).toBe(false)
    expect(canRecord({ targets: [] })).toBe(false)
    // Everyone may see it, but it still doesn't call this Section.
    expect(canRecord({ event: { ...rehearsal, audienceAll: true }, targets: targetChoir("choir-b") })).toBe(false)
  })
})
