import { describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { AudienceMembership } from "./audience"
import { canAccessSectionAttendance, canSelfReportAttendance } from "./attendance-policy"

const begins = new Date("2026-12-14T17:00:00Z")
const ends = new Date("2026-12-14T19:00:00Z")
const current = new Date("2026-12-15T10:00:00Z")
const event = {
  type: "Rehearsal",
  status: "Published",
  participationMode: "ResponseRequiredStrict",
  startsAt: begins,
  endsAt: ends,
  targets: [{ groupId: "choir-a", groupType: GroupType.Choir, voiceFamily: null }]
} as const
const membership = [
  {
    groupId: "choir-a",
    groupType: GroupType.Choir,
    choirId: null,
    voice: null,
    startDate: "2026-01-01",
    endDate: null
  },
  {
    groupId: "section-a",
    groupType: GroupType.Section,
    choirId: "choir-a",
    voice: "B1",
    startDate: "2026-01-01",
    endDate: "2026-12-15"
  }
] satisfies [AudienceMembership, AudienceMembership]
const actor = { userId: "parent", isAdmin: false }
const appointments = [
  {
    userId: actor.userId,
    contextGroupId: "section-a",
    positionCode: PositionCode.SectionParent,
    startDate: "2026-01-01",
    endDate: null
  }
] as const
const groups = [{ id: "section-a", type: GroupType.Section, active: true }] as const

describe("attendance policy", () => {
  test("separate from RSVP and open for self-report only after the event", () => {
    expect(canSelfReportAttendance(event, membership, "singer", null, begins)).toBe(false)
    expect(canSelfReportAttendance(event, membership, "singer", null, ends)).toBe(true)
    expect(canSelfReportAttendance(event, membership, "singer", { recordedBy: "singer" }, current)).toBe(true)
    expect(canSelfReportAttendance(event, membership, "singer", null, new Date("2026-12-21T19:00:00Z"))).toBe(false)
  })
  test("staff and unknown recorders take precedence over self-report", () => {
    for (const recordedBy of ["parent", null]) {
      expect(canSelfReportAttendance(event, membership, "singer", { recordedBy }, current)).toBe(false)
    }
    expect(canSelfReportAttendance(event, [], "singer", null, current)).toBe(false)
    expect(canSelfReportAttendance({ ...event, status: "Cancelled" }, membership, "singer", null, current)).toBe(false)
  })
  test("a current section parent may manage an actual historical member in the targeted choir", () => {
    expect(canAccessSectionAttendance(actor, event, membership, appointments, groups, begins)).toBe(true)
    expect(canAccessSectionAttendance(actor, event, membership, appointments, groups, current)).toBe(true)
    expect(
      canAccessSectionAttendance(
        actor,
        { ...event, type: "Concert", targets: [] },
        membership,
        appointments,
        groups,
        current
      )
    ).toBe(true)
    expect(
      canAccessSectionAttendance(actor, { ...event, type: "Concert" }, membership, appointments, groups, current)
    ).toBe(true)
    expect(
      canAccessSectionAttendance(
        actor,
        event,
        membership,
        [{ ...appointments[0], endDate: "2026-12-15" }],
        groups,
        current
      )
    ).toBe(false)
    expect(
      canAccessSectionAttendance(actor, event, membership, appointments, [{ ...groups[0], active: false }], current)
    ).toBe(false)
    expect(
      canAccessSectionAttendance(
        actor,
        event,
        [membership[0], { ...membership[1], groupId: "section-b" }],
        appointments,
        groups,
        current
      )
    ).toBe(false)
    expect(
      canAccessSectionAttendance(
        actor,
        { ...event, targets: [{ groupId: "choir-b", groupType: GroupType.Choir, voiceFamily: null }] },
        membership,
        appointments,
        groups,
        current
      )
    ).toBe(false)
    expect(
      canAccessSectionAttendance(actor, { ...event, type: "Social" }, membership, appointments, groups, current)
    ).toBe(false)
  })
})
