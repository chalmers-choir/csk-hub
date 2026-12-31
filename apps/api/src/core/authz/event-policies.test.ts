import { describe, expect, test } from "bun:test"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import type { AuthorizationActor, GroupAttributes, PermissionContext, PositionAppointmentAttributes } from "./model"
import { evaluatePermission } from "./policy-registry"

const owner: AuthorizationActor = { userId: "owner", isAdmin: false }
const other: AuthorizationActor = { userId: "other", isAdmin: false }
const admin: AuthorizationActor = { userId: "admin", isAdmin: true }

const group: GroupAttributes = { id: "group", type: GroupType.Board, active: true }
const holding: PositionAppointmentAttributes = {
  userId: owner.userId,
  contextGroupId: group.id,
  positionCode: PositionCode.Chair,
  ...organisationYearPeriod(currentOrganisationYear(stockholmToday()))
}
const groupContext: PermissionContext["group.manageContent"] = {
  group,
  positionAppointments: [holding]
}

describe("Event policies", () => {
  const event = { id: "event", organiserGroupId: group.id, type: "Gig" as const, seriesId: null }
  const context = {
    ...groupContext,
    groups: [group],
    targets: [],
    event,
    proposedOrganiser: groupContext,
    proposedEvent: { type: "Gig" as const, targets: [] }
  }

  test("creation requires exact active non-Choir representation or explicit Admin authority", () => {
    expect(evaluatePermission(owner, { action: "event.create", context: groupContext })).toBe(true)
    for (const facts of [
      { ...groupContext, group: null },
      { ...groupContext, group: { ...group, active: false } },
      { ...groupContext, group: { ...group, type: GroupType.Choir } },
      { ...groupContext, positionAppointments: [] }
    ]) {
      expect(evaluatePermission(owner, { action: "event.create", context: facts })).toBe(false)
      expect(evaluatePermission(admin, { action: "event.create", context: facts })).toBe(true)
    }
  })

  test("updates require authority for both existing and proposed organisers, including removal", () => {
    for (const proposedOrganiser of [
      { ...groupContext, group: null },
      { ...groupContext, group: { ...group, id: "foreign" } },
      { ...groupContext, group: { ...group, type: GroupType.Choir } },
      { ...groupContext, group: { ...group, active: false } }
    ]) {
      expect(evaluatePermission(owner, { action: "event.update", context: { ...context, proposedOrganiser } })).toBe(
        false
      )
      expect(evaluatePermission(admin, { action: "event.update", context: { ...context, proposedOrganiser } })).toBe(
        true
      )
    }
  })

  test("every instance action binds the Event to its organiser; Admin can manage orphaned or archived organisers", () => {
    for (const action of ["event.manage", "event.update", "event.changeStatus", "event.delete"] as const) {
      expect(evaluatePermission(owner, { action, context })).toBe(true)
      expect(evaluatePermission(other, { action, context })).toBe(false)
      expect(evaluatePermission(null, { action, context })).toBe(false)
      for (const facts of [
        { ...context, event: { ...event, organiserGroupId: "unrelated" } },
        { ...context, event: { ...event, organiserGroupId: null }, group: null },
        { ...context, group: { ...group, active: false } },
        { ...context, group: { ...group, type: GroupType.Choir } },
        { ...context, positionAppointments: [] },
        { ...context, positionAppointments: [{ ...holding, endDate: "2026-01-01" }] }
      ]) {
        expect(evaluatePermission(owner, { action, context: facts })).toBe(false)
        expect(evaluatePermission(admin, { action, context: facts })).toBe(true)
      }
      expect(evaluatePermission(admin, { action, context: { ...context, event: null } })).toBe(false)
    }
  })
})

describe("Board scheduling of Choirs' Series Rehearsals", () => {
  // `holding` makes owner a current Position holder in `group`, an active Board.
  const choir: GroupAttributes = { id: "choir", type: GroupType.Choir, active: true }
  const choirTarget = { groupId: choir.id, groupType: GroupType.Choir, voiceFamily: null }
  const rehearsal = { id: "rehearsal", organiserGroupId: choir.id, type: "Rehearsal" as const, seriesId: "series" }
  const choirContext = { group: choir, positionAppointments: [holding] }
  const context = {
    ...choirContext,
    groups: [group, choir],
    targets: [choirTarget],
    event: rehearsal,
    proposedOrganiser: choirContext,
    proposedEvent: { type: "Rehearsal" as const, targets: [choirTarget] }
  }
  const instanceActions = ["event.manage", "event.update", "event.changeStatus", "event.delete"] as const

  test("the tool is for Admins and current Position holders in an active Board group", () => {
    const schedule = { groups: [group, choir], positionAppointments: [holding] }
    expect(evaluatePermission(owner, { action: "event.scheduleRehearsals", context: schedule })).toBe(true)
    expect(evaluatePermission(other, { action: "event.scheduleRehearsals", context: schedule })).toBe(false)
    expect(evaluatePermission(null, { action: "event.scheduleRehearsals", context: schedule })).toBe(false)
    for (const facts of [
      { ...schedule, groups: [{ ...group, active: false }, choir] },
      { ...schedule, groups: [{ ...group, type: GroupType.GigCommittee }, choir] },
      { ...schedule, positionAppointments: [{ ...holding, endDate: "2026-01-01" }] },
      { ...schedule, positionAppointments: [{ ...holding, contextGroupId: choir.id }] }
    ]) {
      expect(evaluatePermission(owner, { action: "event.scheduleRehearsals", context: facts })).toBe(false)
      expect(evaluatePermission(admin, { action: "event.scheduleRehearsals", context: facts })).toBe(true)
    }
  })

  test("the Board manages a Rehearsal in a Series whose only Target is one whole Choir", () => {
    for (const action of instanceActions) {
      expect(evaluatePermission(owner, { action, context })).toBe(true)
      expect(evaluatePermission(other, { action, context })).toBe(false)
      for (const facts of [
        { ...context, event: { ...rehearsal, seriesId: null } },
        { ...context, event: { ...rehearsal, type: "Gig" as const } },
        { ...context, targets: [] },
        { ...context, targets: [{ ...choirTarget, voiceFamily: "B" as const }] },
        { ...context, targets: [choirTarget, { ...choirTarget, groupId: "other-choir" }] },
        { ...context, targets: [{ ...choirTarget, groupType: GroupType.Section }] },
        { ...context, groups: [{ ...group, active: false }, choir] },
        { ...context, positionAppointments: [{ ...holding, endDate: "2026-01-01" }] }
      ]) {
        expect(evaluatePermission(owner, { action, context: facts })).toBe(false)
        expect(evaluatePermission(admin, { action, context: facts })).toBe(true)
      }
    }
  })

  test("a Board update must leave it a Choir's Series Rehearsal under the same organiser", () => {
    for (const facts of [
      { ...context, proposedOrganiser: { ...choirContext, group: { ...group, id: "foreign" } } },
      { ...context, proposedOrganiser: { ...choirContext, group: null } },
      { ...context, proposedEvent: { type: "Gig" as const, targets: [choirTarget] } },
      { ...context, proposedEvent: { type: "Rehearsal" as const, targets: [] } },
      {
        ...context,
        proposedEvent: { type: "Rehearsal" as const, targets: [{ ...choirTarget, voiceFamily: "S" as const }] }
      }
    ]) {
      expect(evaluatePermission(owner, { action: "event.update", context: facts })).toBe(false)
      expect(evaluatePermission(admin, { action: "event.update", context: facts })).toBe(true)
    }
  })
})

describe("A Dirigent and their own Choir's rehearsals", () => {
  const choir: GroupAttributes = { id: "choir", type: GroupType.Choir, active: true }
  const otherChoir: GroupAttributes = { ...choir, id: "other-choir" }
  const conducting: PositionAppointmentAttributes = {
    ...holding,
    contextGroupId: choir.id,
    positionCode: PositionCode.Conductor
  }
  const organisation = { groups: [choir, otherChoir], positionAppointments: [conducting] }

  const canSchedule = (choirGroupId: string | undefined, facts = organisation) =>
    evaluatePermission(owner, { action: "event.scheduleRehearsals", context: { ...facts, choirGroupId } })

  test("they schedule for their own active Choir and no other", () => {
    expect(canSchedule(choir.id)).toBe(true)
    expect(canSchedule(otherChoir.id)).toBe(false)
    expect(canSchedule(undefined)).toBe(false)
    expect(canSchedule(choir.id, { ...organisation, groups: [{ ...choir, active: false }] })).toBe(false)
  })

  test("another Position in the Choir gives no such right", () => {
    const librarian = { ...conducting, positionCode: PositionCode.MusicLibrarian }
    expect(canSchedule(choir.id, { ...organisation, positionAppointments: [librarian] })).toBe(false)
  })

  test("they manage a Series Rehearsal only when their Choir also organises it", () => {
    const canManage = (organiserGroupId: string | null) =>
      evaluatePermission(owner, {
        action: "event.changeStatus",
        context: {
          ...organisation,
          group: null,
          event: { id: "rehearsal", organiserGroupId, type: "Rehearsal", seriesId: "series" },
          targets: [{ groupId: choir.id, groupType: GroupType.Choir, voiceFamily: null }]
        }
      })

    expect(canManage(choir.id)).toBe(true)
    expect(canManage(otherChoir.id)).toBe(false)
    expect(canManage(null)).toBe(false)
  })
})
