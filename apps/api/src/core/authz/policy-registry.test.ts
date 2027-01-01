import { expect, test } from "bun:test"
import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import type {
  AuthorizationActor,
  GroupAttributes,
  PermissionContext,
  PermissionRequest,
  PositionAppointmentAttributes,
  PostAttributes
} from "./model"
import { evaluatePermission } from "./policy-registry"

const owner: AuthorizationActor = { userId: "owner", isAdmin: false }
const admin: AuthorizationActor = { userId: "admin", isAdmin: true }

const group: GroupAttributes = { id: "group", type: GroupType.Board, active: true, organisationYear: null }
const holding: PositionAppointmentAttributes = {
  userId: owner.userId,
  contextGroupId: group.id,
  positionCode: PositionCode.Chair,
  ...organisationYearPeriod(currentOrganisationYear(stockholmToday()))
}
const groupContext: PermissionContext["group.manageEvents"] = {
  group,
  groups: [group],
  memberships: [],
  positionAppointments: [holding]
}

const post: PostAttributes = {
  id: "post",
  publisherGroupId: null,
  firstPublishedAt: new Date("2026-01-01"),
  audienceAll: true,
  audienceMembership: EVERY_STATUS,
  visibility: NOBODY_ELSE,
  authorId: owner.userId,
  status: "Published"
}

test("baseline application access allows active actors and denies anonymous requests", () => {
  expect(evaluatePermission(owner, { action: "app.access" })).toBe(true)
  expect(evaluatePermission(admin, { action: "app.access" })).toBe(true)
  expect(evaluatePermission(null, { action: "app.access" })).toBe(false)
})

test("administrative grants are explicit and unavailable to other actors", () => {
  for (const action of [
    "oidcClient.manage",
    "admin.access",
    "changeLog.read",
    "event.administer",
    "org.manage",
    "user.administer",
    "notification.broadcast"
  ] as const) {
    expect(evaluatePermission(owner, { action })).toBe(false)
    expect(evaluatePermission(admin, { action })).toBe(true)
    expect(evaluatePermission(null, { action })).toBe(false)
  }
})

test("every action denies without an active actor, and unknown runtime actions deny", () => {
  const requests = [
    { action: "app.access" },
    { action: "post.create" },
    { action: "org.manageGigGroups", context: { groups: [], positionAppointments: [] } },
    ...(["post.read", "post.update", "post.publish", "post.unpublish", "post.discard"] as const).map((action) => ({
      action,
      context: { post }
    })),
    ...(["group.publishPost", "group.manageEvents"] as const).map((action) => ({ action, context: groupContext })),
    ...(["member.read", "member.readEmail", "member.editProfile"] as const).map((action) => ({
      action,
      context: { member: { id: owner.userId, banned: false } }
    })),
    ...(
      [
        "admin.access",
        "changeLog.read",
        "event.administer",
        "org.manage",
        "user.administer",
        "notification.broadcast"
      ] as const
    ).map((action) => ({
      action
    }))
  ] satisfies PermissionRequest[]
  for (const request of requests) expect(evaluatePermission(null, request)).toBe(false)
  for (const action of ["unsupported", "constructor", "toString", "__proto__"]) {
    expect(evaluatePermission(admin, { action } as unknown as PermissionRequest)).toBe(false)
  }
})
