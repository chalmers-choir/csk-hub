import { expect, test } from "bun:test"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import type { AuthorizationActor, GroupAttributes, PositionAppointmentAttributes } from "./model"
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
test("only current gig coordinator positions in their active contexts grant gig management", () => {
  const today = stockholmToday()
  const board = { id: group.id, type: GroupType.Board, active: true, organisationYear: null }
  const choir = { id: group.id, type: GroupType.Choir, active: true, organisationYear: null }
  const can = (
    positionCode: PositionCode,
    contextGroup: GroupAttributes,
    overrides: Partial<PositionAppointmentAttributes> = {}
  ) =>
    evaluatePermission(owner, {
      action: "org.manageGigGroups",
      context: { groups: [contextGroup], positionAppointments: [{ ...holding, positionCode, ...overrides }] }
    })
  expect(can(PositionCode.OrganisationGigCoordinator, board)).toBe(true)
  expect(can(PositionCode.ChoirGigCoordinator, choir)).toBe(true)
  expect(can(PositionCode.OrganisationGigCoordinator, choir)).toBe(false)
  expect(can(PositionCode.ChoirGigCoordinator, board)).toBe(false)
  expect(can(PositionCode.GigLeader, { ...board, type: GroupType.GigGroup })).toBe(false)
  expect(can(PositionCode.Chair, board)).toBe(false)
  expect(can(PositionCode.OrganisationGigCoordinator, { ...board, active: false })).toBe(false)
  expect(can(PositionCode.OrganisationGigCoordinator, board, { endDate: today })).toBe(false)
  expect(can(PositionCode.ChoirGigCoordinator, choir, { startDate: addDays(today, 1) })).toBe(false)
  expect(can(PositionCode.ChoirGigCoordinator, choir, { userId: other.userId })).toBe(false)
  expect(
    evaluatePermission(admin, { action: "org.manageGigGroups", context: { groups: [], positionAppointments: [] } })
  ).toBe(true)
})
