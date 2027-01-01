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

const group: GroupAttributes = { id: "group", type: GroupType.Board, active: true, organisationYear: null }
const holding: PositionAppointmentAttributes = {
  userId: owner.userId,
  contextGroupId: group.id,
  positionCode: PositionCode.Chair,
  ...organisationYearPeriod(currentOrganisationYear(stockholmToday()))
}
const membership = { userId: owner.userId, groupId: group.id, startDate: "2020-01-01", endDate: null }
const groupContext: PermissionContext["event.create"] = {
  type: "Gig",
  group,
  groups: [group],
  memberships: [membership],
  positionAppointments: [holding]
}

describe("Event policies", () => {
  const event = { id: "event", organiserGroupId: group.id, type: "Gig" as const, seriesId: null, audienceAll: false }
  const context = {
    ...groupContext,
    targets: [],
    event,
    proposedOrganiser: group,
    proposedEvent: { type: "Gig" as const, audienceAll: false, targets: [] }
  }

  test("creation requires exact active non-Choir representation or explicit Admin authority", () => {
    expect(evaluatePermission(owner, { action: "event.create", context: groupContext })).toBe(true)
    for (const facts of [
      { ...groupContext, group: null },
      { ...groupContext, group: { ...group, active: false } },
      { ...groupContext, group: { ...group, type: GroupType.Choir } },
      { ...groupContext, memberships: [] }
    ]) {
      expect(evaluatePermission(owner, { action: "event.create", context: facts })).toBe(false)
      expect(evaluatePermission(admin, { action: "event.create", context: facts })).toBe(true)
    }
  })

  test("updates require authority for both existing and proposed organisers, including removal", () => {
    for (const proposedOrganiser of [
      null,
      { ...group, id: "foreign" },
      { ...group, type: GroupType.Choir },
      { ...group, active: false }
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
        { ...context, memberships: [] },
        { ...context, memberships: [{ ...membership, endDate: "2026-01-01" }] }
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
  const choir: GroupAttributes = { id: "choir", type: GroupType.Choir, active: true, organisationYear: null }
  const choirTarget = { groupId: choir.id, groupType: GroupType.Choir, voiceFamily: null }
  const rehearsal = {
    id: "rehearsal",
    organiserGroupId: choir.id,
    type: "Rehearsal" as const,
    seriesId: "series",
    audienceAll: false
  }
  const context = {
    group: choir,
    groups: [group, choir],
    memberships: [membership],
    positionAppointments: [holding],
    targets: [choirTarget],
    event: rehearsal,
    proposedOrganiser: choir,
    proposedEvent: { type: "Rehearsal" as const, audienceAll: false, targets: [choirTarget] }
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
      { ...context, proposedOrganiser: { ...group, id: "foreign" } },
      { ...context, proposedOrganiser: null },
      { ...context, proposedEvent: { type: "Gig" as const, audienceAll: false, targets: [choirTarget] } },
      { ...context, proposedEvent: { type: "Rehearsal" as const, audienceAll: false, targets: [] } },
      {
        ...context,
        proposedEvent: {
          type: "Rehearsal" as const,
          audienceAll: false,
          targets: [{ ...choirTarget, voiceFamily: "S" as const }]
        }
      }
    ]) {
      expect(evaluatePermission(owner, { action: "event.update", context: facts })).toBe(false)
      expect(evaluatePermission(admin, { action: "event.update", context: facts })).toBe(true)
    }
  })

  test("may narrow who else sees a rehearsal, but not add anyone", () => {
    const shown = { csk: false, choirs: ["MK" as const], active: true, passive: true, former: false }
    const update = (visibility: typeof shown | { csk: boolean; choirs: ("MK" | "DK")[] }) => ({
      ...context,
      event: { ...context.event, visibility: shown },
      proposedEvent: { ...context.proposedEvent, visibility: { ...shown, ...visibility } }
    })
    for (const visibility of [shown, { ...shown, passive: false }, { csk: false, choirs: [] }])
      expect(evaluatePermission(owner, { action: "event.update", context: update(visibility) })).toBe(true)
    for (const visibility of [
      { ...shown, former: true },
      { csk: true, choirs: [] },
      { csk: false, choirs: ["MK" as const, "DK" as const] }
    ])
      expect(evaluatePermission(owner, { action: "event.update", context: update(visibility) })).toBe(false)
  })

  test("scheduling doesn't include showing a rehearsal to the rest of CSK, but one shown to them stays manageable", () => {
    const opened = { type: "Rehearsal" as const, audienceAll: true, targets: [choirTarget] }
    const opening = { ...context, proposedEvent: opened }
    expect(evaluatePermission(owner, { action: "event.update", context: opening })).toBe(false)
    expect(evaluatePermission(admin, { action: "event.update", context: opening })).toBe(true)

    const alreadyOpen = { ...opening, event: { ...rehearsal, audienceAll: true } }
    for (const facts of [alreadyOpen, { ...alreadyOpen, proposedEvent: { ...opened, audienceAll: false } }]) {
      expect(evaluatePermission(owner, { action: "event.update", context: facts })).toBe(true)
    }

    const representative = {
      ...opening,
      proposedOrganiser: group,
      group,
      event: { ...rehearsal, organiserGroupId: group.id }
    }
    expect(evaluatePermission(owner, { action: "event.update", context: representative })).toBe(true)
  })
})

describe("A Dirigent and their own Choir's rehearsals", () => {
  const choir: GroupAttributes = { id: "choir", type: GroupType.Choir, active: true, organisationYear: null }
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
          memberships: [],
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

describe("Concerts", () => {
  const board: GroupAttributes = { ...group, id: "board" }
  const kk: GroupAttributes = { id: "KK", type: GroupType.Choir, active: true, organisationYear: null }
  const mk: GroupAttributes = { ...kk, id: "MK" }
  const committee: GroupAttributes = { ...group, id: "committee", type: GroupType.ConcertCommittee }

  const appointed = (positionCode: PositionCode, contextGroupId: string) => ({
    groups: [board, kk, mk, committee],
    memberships: [{ ...membership, groupId: committee.id }],
    positionAppointments: [{ ...holding, positionCode, contextGroupId }]
  })
  const ofKk = appointed(PositionCode.ChoirConcertMaster, kk.id)
  const first = appointed(PositionCode.FirstConcertMaster, board.id)

  const canCreate = (facts: typeof ofKk, organiser: GroupAttributes, type: "Concert" | "Gig" = "Concert") =>
    evaluatePermission(owner, { action: "event.create", context: { ...facts, group: organiser, type } })

  function canUpdate(
    facts: typeof ofKk,
    organiser: GroupAttributes | null,
    proposed: { organiser?: GroupAttributes; type?: "Concert" | "Gig" } = {}
  ) {
    const event = {
      id: "concert",
      organiserGroupId: organiser?.id ?? null,
      type: "Concert" as const,
      seriesId: null,
      audienceAll: false
    }
    return evaluatePermission(owner, {
      action: "event.update",
      context: {
        ...facts,
        group: organiser,
        event,
        targets: [],
        proposedOrganiser: proposed.organiser ?? organiser,
        proposedEvent: { type: proposed.type ?? "Concert", audienceAll: false, targets: [] }
      }
    })
  }

  test("a Choir's Konsertmästare creates and manages those of their own Choir", () => {
    expect(canCreate(ofKk, kk)).toBe(true)
    expect(canCreate(ofKk, mk)).toBe(false)
    expect(canCreate(ofKk, { ...kk, active: false })).toBe(false)

    expect(canUpdate(ofKk, kk)).toBe(true)
    expect(canUpdate(ofKk, mk)).toBe(false)
  })

  test("the Första konsertmästare creates them for every Choir and manages every one", () => {
    for (const choir of [kk, mk]) expect(canCreate(first, choir)).toBe(true)
    for (const organiser of [kk, mk, committee, null]) expect(canUpdate(first, organiser)).toBe(true)
  })

  test("neither may organise anything else for a Choir", () => {
    for (const facts of [ofKk, first]) {
      expect(canCreate(facts, kk, "Gig")).toBe(false)
      expect(canUpdate(facts, kk, { type: "Gig" })).toBe(false)
      expect(canUpdate(facts, kk, { organiser: committee, type: "Gig" })).toBe(true)
    }
    expect(canUpdate(ofKk, kk, { organiser: mk })).toBe(false)
  })
})

describe("an Event of last year's committee", () => {
  const thisYear = currentOrganisationYear(stockholmToday())
  const committee = { type: GroupType.SocialCommittee, active: true }
  const lastYears: GroupAttributes = { ...committee, id: "last year", organisationYear: thisYear - 1 }
  const thisYears: GroupAttributes = { ...committee, id: "this year", organisationYear: thisYear }
  const event = {
    id: "party",
    organiserGroupId: lastYears.id,
    type: "Social" as const,
    seriesId: null,
    audienceAll: false
  }

  const memberOf = (groupId: string) => ({
    groups: [lastYears, thisYears],
    memberships: [{ ...membership, groupId }],
    positionAppointments: []
  })
  const canUpdate = (groupId: string, proposedOrganiser: GroupAttributes) =>
    evaluatePermission(owner, {
      action: "event.update",
      context: {
        ...memberOf(groupId),
        group: lastYears,
        event,
        targets: [],
        proposedOrganiser,
        proposedEvent: { type: "Social", audienceAll: false, targets: [] }
      }
    })

  test("is managed by this year's, which may leave the organiser as it is or take its place", () => {
    expect(canUpdate(thisYears.id, lastYears)).toBe(true)
    expect(canUpdate(thisYears.id, thisYears)).toBe(true)
    expect(canUpdate(lastYears.id, lastYears)).toBe(false)
  })

  test("gives nobody the right to organise a new one in its name", () => {
    const context = { ...memberOf(thisYears.id), group: lastYears, type: "Social" as const }
    expect(evaluatePermission(owner, { action: "event.create", context })).toBe(false)
  })
})
