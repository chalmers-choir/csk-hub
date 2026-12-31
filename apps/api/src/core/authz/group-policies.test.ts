import { describe, expect, test } from "bun:test"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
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

describe("Group policies", () => {
  test("Board work needs a current appointment for this actor in this exact Group", () => {
    for (const action of ["group.publishPost", "group.manageContent", "group.manageEvents"] as const) {
      expect(evaluatePermission(owner, { action, context: groupContext })).toBe(true)
      expect(evaluatePermission(other, { action, context: groupContext })).toBe(false)
      expect(evaluatePermission(owner, { action, context: { ...groupContext, positionAppointments: [] } })).toBe(false)
      expect(
        evaluatePermission(owner, { action, context: { ...groupContext, group: { ...group, id: "another-group" } } })
      ).toBe(false)
      expect(
        evaluatePermission(owner, {
          action,
          context: { ...groupContext, positionAppointments: [{ ...holding, userId: other.userId }] }
        })
      ).toBe(false)
    }
  })

  test("Choir work and Membership/Position administration require explicit Admin authority", () => {
    for (const action of ["group.publishPost", "group.manageContent", "group.manageEvents"] as const) {
      const context = { ...groupContext, group: { ...group, type: GroupType.Choir } }
      expect(evaluatePermission(owner, { action, context })).toBe(false)
      expect(evaluatePermission(admin, { action, context })).toBe(action !== "group.publishPost")
      expect(evaluatePermission(admin, { action, context: { group, positionAppointments: [] } })).toBe(true)
    }
    for (const action of ["group.manageMemberships", "group.managePositions"] as const) {
      expect(evaluatePermission(owner, { action, context: { group } })).toBe(false)
      expect(evaluatePermission(admin, { action, context: { group } })).toBe(true)
    }
  })

  test("missing and archived Groups deny even Admin", () => {
    for (const resource of [null, { ...group, active: false }]) {
      for (const action of [
        "group.publishPost",
        "group.manageContent",
        "group.manageEvents",
        "group.manageMemberships",
        "group.managePositions"
      ] as const) {
        expect(evaluatePermission(admin, { action, context: { ...groupContext, group: resource } })).toBe(false)
      }
    }
  })

  test("periods exclude prepared and ended participation and include current dated terms", () => {
    const today = stockholmToday()
    const tomorrow = addDays(today, 1)
    for (const dates of [
      { startDate: tomorrow, endDate: null },
      { startDate: holding.startDate, endDate: today }
    ]) {
      expect(
        evaluatePermission(owner, {
          action: "group.manageContent",
          context: { ...groupContext, positionAppointments: [{ ...holding, ...dates }] }
        })
      ).toBe(false)
    }
    expect(
      evaluatePermission(owner, {
        action: "group.manageContent",
        context: { ...groupContext, positionAppointments: [{ ...holding, startDate: today, endDate: tomorrow }] }
      })
    ).toBe(true)
  })
})
