import { describe, expect, test } from "bun:test"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { AuthorizationActor, GroupAttributes, RepresentationFacts } from "./model"
import { evaluatePermission } from "./policy-registry"

const today = stockholmToday()
const thisYear = currentOrganisationYear(today)
const person: AuthorizationActor = { userId: "person", isAdmin: false }
const other: AuthorizationActor = { userId: "other", isAdmin: false }
const admin: AuthorizationActor = { userId: "admin", isAdmin: true }

const period = { startDate: "2020-01-01", endDate: null }
const membership = { userId: person.userId, groupId: "group", ...period }
const appointment = { userId: person.userId, contextGroupId: "group", positionCode: PositionCode.GigLeader, ...period }

const inGroup = { memberships: [membership], positionAppointments: [] }
const holdsPosition = { memberships: [membership], positionAppointments: [appointment] }

function groupOf(type: GroupType, changes: Partial<GroupAttributes> = {}): GroupAttributes {
  return { id: "group", type, active: true, organisationYear: null, ...changes }
}

/** What the actor may do in the Group's name. */
function actsAs(
  actor: AuthorizationActor,
  group: GroupAttributes | null,
  facts: Omit<RepresentationFacts, "groups"> = inGroup
) {
  const context = { ...facts, group, groups: group ? [group] : [] }
  return (["group.publishPost", "group.manageEvents"] as const).filter((action) =>
    evaluatePermission(actor, { action, context })
  )
}

const everything = ["group.publishPost", "group.manageEvents"] as const

describe("acting for a Group", () => {
  test("is for anyone in the Board, a committee or another Group", () => {
    const exceptions: GroupType[] = [GroupType.Choir, GroupType.Section, GroupType.GigGroup, GroupType.ParentsMeeting]
    for (const type of Object.values(GroupType).filter((type) => !exceptions.includes(type))) {
      expect({ type, actions: actsAs(person, groupOf(type)) }).toEqual({ type, actions: [...everything] })
      expect(actsAs(other, groupOf(type))).toEqual([])
      expect(actsAs(person, groupOf(type, { id: "another" }))).toEqual([])
    }
  })

  test("Föräldramötet can organise Events but cannot publish Posts, even through an Admin", () => {
    const meeting = groupOf(GroupType.ParentsMeeting)
    expect(actsAs(person, meeting)).toEqual(["group.manageEvents"])
    expect(actsAs(admin, meeting)).toEqual(["group.manageEvents"])
    expect(actsAs(other, meeting)).toEqual([])
  })

  test("takes the Position itself in a Section or gig group: its Stämförälder or Gigledare", () => {
    for (const type of [GroupType.Section, GroupType.GigGroup]) {
      expect(actsAs(person, groupOf(type))).toEqual([])
      expect(actsAs(person, groupOf(type), holdsPosition)).toEqual([...everything])
      expect(actsAs(other, groupOf(type), holdsPosition)).toEqual([])
    }
  })

  test("is for no one in a Choir; an Admin may organise its Events, but not publish as one", () => {
    expect(actsAs(person, groupOf(GroupType.Choir), holdsPosition)).toEqual([])
    expect(actsAs(admin, groupOf(GroupType.Choir))).toEqual(["group.manageEvents"])
  })

  test("begins and ends with the Membership or the Position", () => {
    for (const dates of [
      { startDate: addDays(today, 1), endDate: null },
      { startDate: "2020-01-01", endDate: today }
    ]) {
      const memberships = [{ ...membership, ...dates }]
      const positionAppointments = [{ ...appointment, ...dates }]
      expect(actsAs(person, groupOf(GroupType.WebTeam), { memberships, positionAppointments })).toEqual([])
      expect(actsAs(person, groupOf(GroupType.GigGroup), { ...holdsPosition, positionAppointments })).toEqual([])
    }
  })

  test("stops when the Group is archived or its year is over, also for an Admin", () => {
    const committee = GroupType.SocialCommittee
    expect(actsAs(person, groupOf(committee, { organisationYear: thisYear }))).toEqual([...everything])

    for (const group of [
      null,
      groupOf(committee, { active: false }),
      groupOf(committee, { organisationYear: thisYear - 1 }),
      groupOf(committee, { organisationYear: thisYear + 1 })
    ]) {
      expect(actsAs(person, group)).toEqual([])
      expect(actsAs(admin, group)).toEqual([])
    }
  })
})
