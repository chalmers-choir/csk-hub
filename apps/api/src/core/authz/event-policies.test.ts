import { describe, expect, test } from "bun:test"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import type { EventType } from "@csk-hub/shared/features/events/model"
import type { AuthorizationActor, GroupAttributes, PermissionContext, PositionAppointmentAttributes } from "./model"
import { NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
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
  type: "Meeting",
  audienceAll: false,
  targets: [],
  isPersonal: false,
  group,
  groups: [group],
  memberships: [membership],
  positionAppointments: [holding]
}

describe("Event policies", () => {
  const event = {
    id: "event",
    organiserGroupId: group.id,
    createdBy: null,
    type: "Meeting" as const,
    visibility: NOBODY_ELSE,
    audienceAll: false
  }
  const context = {
    ...groupContext,
    targets: [],
    event,
    proposedOrganiser: group,
    proposedEvent: {
      type: "Meeting" as const,
      visibility: NOBODY_ELSE,
      audienceAll: false,
      targets: [],
      isPersonal: false
    }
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
      expect(evaluatePermission(admin, { action: "event.create", context: facts })).toBe(facts.group !== null)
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

describe("Board scheduling of Choirs' rehearsals", () => {
  // `holding` makes owner a current Position holder in `group`, an active Board.
  const choir: GroupAttributes = { id: "choir", type: GroupType.Choir, active: true, organisationYear: null }
  const choirTarget = { groupId: choir.id, groupType: GroupType.Choir }
  const rehearsal = {
    id: "rehearsal",
    organiserGroupId: choir.id,
    createdBy: null,
    type: "Rehearsal" as const,
    visibility: NOBODY_ELSE,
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
    proposedEvent: {
      type: "Rehearsal" as const,
      visibility: NOBODY_ELSE,
      audienceAll: false,
      targets: [choirTarget],
      isPersonal: false
    }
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

  test("the Board manages a Rehearsal whose only Target is one whole Choir", () => {
    for (const action of instanceActions) {
      expect(evaluatePermission(owner, { action, context })).toBe(true)
      expect(evaluatePermission(other, { action, context })).toBe(false)
      for (const facts of [
        { ...context, event: { ...rehearsal, type: "Gig" as const } },
        { ...context, targets: [] },
        { ...context, targets: [{ ...choirTarget, groupType: GroupType.GigGroup }] },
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

  test("a Board update must leave it a Choir's rehearsal under the same organiser", () => {
    for (const facts of [
      { ...context, proposedOrganiser: { ...group, id: "foreign" } },
      { ...context, proposedOrganiser: null },
      {
        ...context,
        proposedEvent: {
          type: "Gig" as const,
          visibility: NOBODY_ELSE,
          audienceAll: false,
          targets: [choirTarget],
          isPersonal: false
        }
      },
      {
        ...context,
        proposedEvent: {
          type: "Rehearsal" as const,
          visibility: NOBODY_ELSE,
          audienceAll: false,
          targets: [],
          isPersonal: false
        }
      },
      {
        ...context,
        proposedEvent: {
          type: "Rehearsal" as const,
          isPersonal: false,
          visibility: NOBODY_ELSE,
          audienceAll: false,
          targets: [{ ...choirTarget, groupType: GroupType.Section }]
        }
      }
    ]) {
      expect(evaluatePermission(owner, { action: "event.update", context: facts })).toBe(false)
      expect(evaluatePermission(admin, { action: "event.update", context: facts })).toBe(
        facts.proposedOrganiser !== null
      )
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

  test("they create single official rehearsals and rephelger for their own choir only", () => {
    const create = (type: EventType, organiser: GroupAttributes, target: GroupAttributes, audienceAll = false) =>
      evaluatePermission(owner, {
        action: "event.create",
        context: {
          ...organisation,
          memberships: [],
          group: organiser,
          isPersonal: false,
          type,
          audienceAll,
          targets: audienceAll ? [] : [{ groupId: target.id, groupType: target.type }]
        }
      })
    for (const type of ["Rehearsal", "Rephelg"] as const) {
      expect(create(type, choir, choir)).toBe(true)
      expect(create(type, choir, otherChoir)).toBe(false)
      expect(create(type, otherChoir, otherChoir)).toBe(false)
      expect(create(type, choir, choir, true)).toBe(false)
    }
    expect(create("Gig", choir, choir)).toBe(false)
    expect(create("Concert", choir, choir)).toBe(false)
  })

  test("another Position in the Choir gives no such right", () => {
    const librarian = { ...conducting, positionCode: PositionCode.MusicLibrarian }
    expect(canSchedule(choir.id, { ...organisation, positionAppointments: [librarian] })).toBe(false)
  })

  test("they manage a Rehearsal only when their Choir also organises it", () => {
    const canManage = (organiserGroupId: string | null) =>
      evaluatePermission(owner, {
        action: "event.changeStatus",
        context: {
          ...organisation,
          memberships: [],
          group: null,
          event: { id: "rehearsal", organiserGroupId, createdBy: null, type: "Rehearsal" },
          targets: [{ groupId: choir.id, groupType: GroupType.Choir }]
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

  const canCreate = (facts: typeof ofKk, organiser: GroupAttributes, type: "Concert" | "Meeting" = "Concert") =>
    evaluatePermission(owner, {
      action: "event.create",
      context: { ...facts, group: organiser, type, audienceAll: true, targets: [], isPersonal: false }
    })

  function canUpdate(
    facts: typeof ofKk,
    organiser: GroupAttributes | null,
    proposed: { organiser?: GroupAttributes; type?: "Concert" | "Meeting" } = {}
  ) {
    const event = {
      id: "concert",
      organiserGroupId: organiser?.id ?? null,
      createdBy: null,
      type: "Concert" as const,
      visibility: NOBODY_ELSE,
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
        proposedEvent: {
          type: proposed.type ?? "Concert",
          visibility: NOBODY_ELSE,
          audienceAll: false,
          targets: [],
          isPersonal: false
        }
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
      expect(canCreate(facts, kk, "Meeting")).toBe(false)
      expect(canUpdate(facts, kk, { type: "Meeting" })).toBe(false)
      expect(canUpdate(facts, kk, { organiser: committee, type: "Meeting" })).toBe(true)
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
    createdBy: null,
    type: "Social" as const,
    visibility: NOBODY_ELSE,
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
        proposedEvent: { type: "Social", visibility: NOBODY_ELSE, audienceAll: false, targets: [], isPersonal: false }
      }
    })

  test("is managed by this year's, which may leave the organiser as it is or take its place", () => {
    expect(canUpdate(thisYears.id, lastYears)).toBe(true)
    expect(canUpdate(thisYears.id, thisYears)).toBe(true)
    expect(canUpdate(lastYears.id, lastYears)).toBe(false)
  })

  test("gives nobody the right to organise a new one in its name", () => {
    const context = {
      ...memberOf(thisYears.id),
      group: lastYears,
      type: "Social" as const,
      isPersonal: false,
      audienceAll: true,
      targets: []
    }
    expect(evaluatePermission(owner, { action: "event.create", context })).toBe(false)
  })
})

describe("official Event types", () => {
  const sole = (type: GroupType) => ({ ...group, id: type, type })
  const choir = sole(GroupType.Choir)
  const section = sole(GroupType.Section)
  const wholeChoir = { audienceAll: false, targets: [{ groupId: choir.id, groupType: choir.type }] }
  const oneSection = { audienceAll: false, targets: [{ groupId: section.id, groupType: section.type }] }
  const allCsk = { audienceAll: true, targets: [] }

  /** Someone in the Group, who also holds a Position in it. */
  function facts(organiser: GroupAttributes) {
    return {
      group: organiser,
      groups: [organiser, choir],
      memberships: [{ ...membership, groupId: organiser.id }],
      positionAppointments: [{ ...holding, contextGroupId: organiser.id }],
      isPersonal: false
    }
  }
  const canCreate = (organiser: GroupType, type: EventType, audience: typeof wholeChoir | typeof allCsk = allCsk) =>
    evaluatePermission(owner, { action: "event.create", context: { ...facts(sole(organiser)), type, ...audience } })

  test.each([
    ["Concert", [GroupType.ConcertCommittee]],
    ["Gig", [GroupType.GigCommittee]],
    ["Körmöte", [GroupType.Board]],
    ["Social", [GroupType.Board, GroupType.SocialCommittee]],
    ["Rehearsal", [GroupType.Board]],
    ["Rephelg", [GroupType.Other]]
  ] as const)("%s is created only by the responsible committees", (type, organisers) => {
    const allowed = Object.values(GroupType).filter((organiser) => canCreate(organiser, type))
    expect(allowed.sort()).toEqual([...organisers].sort())
  })

  test.each([
    ["Concert", [GroupType.ConcertCommittee, GroupType.Choir]],
    ["Gig", [GroupType.GigCommittee, GroupType.Choir]],
    ["Körmöte", [GroupType.Board]],
    ["Social", [GroupType.Board, GroupType.SocialCommittee]],
    ["Rehearsal", [GroupType.Board, GroupType.Choir]],
    ["Rephelg", [GroupType.Choir, GroupType.Other]]
  ] as const)("Admins also obey the %s organiser-type rule", (type, organisers) => {
    const allowed = Object.values(GroupType).filter((organiser) => {
      const audience = organiser === GroupType.Choir ? wholeChoir : allCsk
      return evaluatePermission(admin, {
        action: "event.create",
        context: { ...facts(sole(organiser)), type, ...audience }
      })
    })
    expect(allowed.sort()).toEqual([...organisers].sort())
    const canChange = (organiser: GroupType) => {
      const proposedOrganiser = sole(organiser)
      const audience = organiser === GroupType.Choir ? wholeChoir : allCsk
      return evaluatePermission(admin, {
        action: "event.update",
        context: {
          ...facts(section),
          targets: oneSection.targets,
          event: {
            id: "event",
            organiserGroupId: section.id,
            createdBy: null,
            type: "Other",
            audienceAll: false,
            visibility: NOBODY_ELSE
          },
          proposedOrganiser,
          proposedEvent: { type, visibility: NOBODY_ELSE, ...audience, isPersonal: false }
        }
      })
    }
    expect(Object.values(GroupType).filter(canChange).sort()).toEqual([...organisers].sort())
  })

  test("choir Gig coordinators organise and manage Gigs for their own Choir, organisation coordinator for all", () => {
    const board = sole(GroupType.Board)
    const otherChoir = { ...choir, id: "other-choir" }
    const gigFacts = (positionCode: PositionCode, contextGroupId: string) => ({
      ...facts(choir),
      groups: [board, choir, otherChoir],
      positionAppointments: [{ ...holding, positionCode, contextGroupId }]
    })
    const own = gigFacts(PositionCode.ChoirGigCoordinator, choir.id)
    const all = gigFacts(PositionCode.OrganisationGigCoordinator, board.id)
    const create = (relationship: typeof own, organiser: GroupAttributes, type: EventType = "Gig") =>
      evaluatePermission(owner, {
        action: "event.create",
        context: { ...relationship, group: organiser, type, ...allCsk }
      })
    const manage = (relationship: typeof own, organiser: GroupAttributes) =>
      evaluatePermission(owner, {
        action: "event.manage",
        context: {
          ...relationship,
          group: organiser,
          targets: [],
          event: { id: "gig", organiserGroupId: organiser.id, createdBy: null, type: "Gig" }
        }
      })
    expect(create(own, choir)).toBe(true)
    expect(create(own, otherChoir)).toBe(false)
    expect(create(own, choir, "Concert")).toBe(false)
    expect(create(all, choir)).toBe(true)
    expect(create(all, otherChoir)).toBe(true)
    expect(manage(own, choir)).toBe(true)
    expect(manage(own, otherChoir)).toBe(false)
    expect(manage(all, otherChoir)).toBe(true)
  })

  test("everyone who represents a Group creates its everyday Events, smaller rehearsals included", () => {
    for (const organiser of [GroupType.Section, GroupType.GigGroup, GroupType.WebTeam]) {
      for (const type of ["Booking", "Meeting", "Other"] as const) expect(canCreate(organiser, type)).toBe(true)
      expect(canCreate(organiser, "Rehearsal", oneSection)).toBe(true)
      expect(canCreate(organiser, "Rehearsal", wholeChoir)).toBe(false)
    }
  })

  test("the Board creates a Choir's rehearsals and rephelger, for that Choir alone", () => {
    const createForChoir = (type: EventType, audience: typeof wholeChoir | typeof allCsk) =>
      evaluatePermission(owner, {
        action: "event.create",
        context: { ...facts(sole(GroupType.Board)), group: choir, type, ...audience }
      })
    for (const type of ["Rehearsal", "Rephelg"] as const) {
      expect(createForChoir(type, wholeChoir)).toBe(true)
      expect(createForChoir(type, allCsk)).toBe(false)
    }
    expect(createForChoir("Gig", wholeChoir)).toBe(false)
  })

  test("a Group keeps managing an official Event it already has, but can't turn another into one", () => {
    const canUpdate = (from: EventType, to: EventType, audience: typeof wholeChoir | typeof allCsk = allCsk) =>
      evaluatePermission(owner, {
        action: "event.update",
        context: {
          ...facts(section),
          targets: oneSection.targets,
          event: {
            id: "event",
            organiserGroupId: section.id,
            createdBy: null,
            type: from,
            audienceAll: false,
            visibility: NOBODY_ELSE
          },
          proposedOrganiser: section,
          proposedEvent: { type: to, visibility: NOBODY_ELSE, ...audience, isPersonal: false }
        }
      })
    expect(canUpdate("Gig", "Gig")).toBe(true)
    expect(canUpdate("Gig", "Other")).toBe(true)
    expect(canUpdate("Other", "Gig")).toBe(false)
    expect(canUpdate("Gig", "Social")).toBe(false)
    expect(canUpdate("Rehearsal", "Rehearsal", oneSection)).toBe(true)
    expect(canUpdate("Rehearsal", "Rehearsal", wholeChoir)).toBe(false)
  })

  test("anyone organises an everyday Event as themselves, and only they and Admins manage it", () => {
    const stranger = { userId: "stranger", isAdmin: false }
    const own = { ...facts(section), group: null, isPersonal: true }
    const create = (type: EventType, actor = stranger) =>
      evaluatePermission(actor, { action: "event.create", context: { ...own, type, ...allCsk } })
    for (const type of ["Booking", "Meeting", "Other"] as const) expect(create(type)).toBe(true)
    for (const type of ["Concert", "Gig", "Körmöte", "Social", "Rehearsal", "Rephelg"] as const) {
      expect(create(type)).toBe(false)
      expect(create(type, { ...stranger, isAdmin: true })).toBe(false)
    }

    const event = {
      id: "event",
      organiserGroupId: null,
      createdBy: stranger.userId,
      type: "Other" as const,
      audienceAll: true,
      visibility: NOBODY_ELSE
    }
    const canUpdate = (actor: typeof stranger, type: EventType, organiser: GroupAttributes | null = null) =>
      evaluatePermission(actor, {
        action: "event.update",
        context: {
          ...own,
          targets: [],
          event,
          proposedOrganiser: organiser,
          proposedEvent: { type, visibility: NOBODY_ELSE, ...allCsk, isPersonal: organiser === null }
        }
      })
    expect(canUpdate(stranger, "Meeting")).toBe(true)
    expect(canUpdate(stranger, "Gig")).toBe(false)
    expect(canUpdate(stranger, "Other", section)).toBe(false)
    expect(canUpdate(owner, "Meeting")).toBe(false)
  })
})
