import { expect, test } from "bun:test"
import type { AuthorizationActor } from "./model"
import { evaluatePermission } from "./policy-registry"

const owner: AuthorizationActor = { userId: "owner", isAdmin: false }
const other: AuthorizationActor = { userId: "other", isAdmin: false }
const admin: AuthorizationActor = { userId: "admin", isAdmin: true }

const member = { id: owner.userId, banned: false }

test("active shared profiles are readable; email and edits remain self-only", () => {
  expect(evaluatePermission(other, { action: "member.read", context: { member } })).toBe(true)
  for (const action of ["member.readEmail", "member.editProfile"] as const) {
    expect(evaluatePermission(owner, { action, context: { member } })).toBe(true)
    expect(evaluatePermission(other, { action, context: { member } })).toBe(false)
    expect(evaluatePermission(admin, { action, context: { member } })).toBe(false)
  }
})

test("missing or deactivated target profiles deny all member actions", () => {
  for (const resource of [null, { ...member, banned: true }]) {
    for (const action of ["member.read", "member.readEmail", "member.editProfile"] as const) {
      expect(evaluatePermission(owner, { action, context: { member: resource } })).toBe(false)
      expect(evaluatePermission(admin, { action, context: { member: resource } })).toBe(false)
    }
  }
})
