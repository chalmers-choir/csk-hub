import { expect, test } from "bun:test"
import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import type { AudienceMembership } from "./event-audience"
import type { AuthorizationActor, PermissionContext } from "./model"
import { evaluatePermission } from "./policy-registry"

const member: AuthorizationActor = { userId: "member", isAdmin: false }
const now = new Date("2026-11-16T12:00:00Z")
const event = {
  id: "event",
  organiserGroupId: "organiser",
  createdBy: null,
  type: "Rehearsal" as const,
  status: "Published" as const,
  startsAt: new Date("2026-10-01T16:00Z"),
  audienceAll: false,
  audienceMembership: EVERY_STATUS,
  visibility: NOBODY_ELSE
}
const organiser = { id: "organiser", type: GroupType.Board, active: true, organisationYear: null }
const membership: AudienceMembership = {
  groupId: "section",
  groupType: GroupType.Section,
  choirId: "choir",
  voice: "B1",
  startDate: "2020-01-01",
  endDate: "2026-10-02"
}
const context: PermissionContext["event.view"] = {
  event,
  group: organiser,
  groups: [organiser],
  memberships: [],
  positionAppointments: [],
  targets: [{ groupId: "section", groupType: GroupType.Section }],
  member: { memberships: [membership], associationPeriods: [] },
  holdsPlace: false,
  now
}

test("scheduled departure retains access until the boundary; historical membership preserves viewing", () => {
  const request = context
  expect(
    evaluatePermission(member, { action: "event.view", context: { ...request, now: new Date("2026-09-30") } })
  ).toBe(true)
  expect(
    evaluatePermission(member, {
      action: "event.view",
      context: {
        ...request,
        member: { memberships: [{ ...membership, endDate: null }], associationPeriods: [] },
        now: new Date("2026-09-30")
      }
    })
  ).toBe(true)
  expect(evaluatePermission(member, { action: "event.view", context: request })).toBe(true)
  // A multi-day Event never switches the membership reference to its current day or end.
  expect(
    evaluatePermission(member, { action: "event.view", context: { ...request, now: new Date("2026-10-03") } })
  ).toBe(true)
  expect(
    evaluatePermission(member, {
      action: "event.view",
      context: {
        ...request,
        member: { memberships: [{ ...membership, startDate: "2026-10-02", endDate: null }], associationPeriods: [] }
      }
    })
  ).toBe(false)
  expect(
    evaluatePermission(member, {
      action: "event.view",
      context: { ...request, event: { ...event, status: "Draft" } }
    })
  ).toBe(false)
})

test("a confirmed place keeps a published Event open to someone it is no longer open to, but never a Draft", () => {
  const outsider = { ...context, member: { memberships: [], associationPeriods: [] } }
  const view = (changes: Partial<typeof outsider>) =>
    evaluatePermission(member, { action: "event.view", context: { ...outsider, ...changes } })
  expect(view({})).toBe(false)
  expect(view({ holdsPlace: true })).toBe(true)
  expect(view({ holdsPlace: true, event: { ...event, status: "Draft" } })).toBe(false)
})

test("whoever can see an Event takes part in its discussion, and nobody does in a Draft's", () => {
  const outsider = { ...context, member: { memberships: [], associationPeriods: [] } }
  const draft = { ...event, status: "Draft" as const }
  const takesPart = (parent: PermissionContext["event.view"], actor = member) =>
    evaluatePermission(actor, { action: "discussion.access", context: parent })

  expect(takesPart(context)).toBe(true)
  expect(takesPart(outsider)).toBe(false)
  expect(takesPart({ ...outsider, holdsPlace: true, event: { ...event, status: "Cancelled" } })).toBe(true)
  for (const actor of [member, { userId: "admin", isAdmin: true }])
    expect(takesPart({ ...context, holdsPlace: true, event: draft }, actor)).toBe(false)
})

test("group Event managers remove comments, but only the author edits", () => {
  const boardMember = { userId: "member", groupId: "organiser", startDate: "2020-01-01", endDate: null }
  const may = (action: "comment.edit" | "comment.delete", authorId: string | null, parent = context) =>
    evaluatePermission(member, { action, context: { parent, comment: { authorId } } })

  expect([may("comment.edit", "member"), may("comment.delete", "member")]).toEqual([true, true])
  expect([may("comment.edit", "other"), may("comment.delete", "other")]).toEqual([false, false])
  const managed = { ...context, memberships: [boardMember] }
  expect([may("comment.edit", "other", managed), may("comment.delete", "other", managed)]).toEqual([false, true])
})

test("a personal Event's creator has no authority to remove other comments, even with an unrelated group role", () => {
  const personal: PermissionContext["event.view"] = {
    ...context,
    event: { ...event, type: "Meeting", organiserGroupId: null, createdBy: member.userId },
    group: null,
    memberships: [{ userId: member.userId, groupId: "organiser", startDate: "2020-01-01", endDate: null }]
  }
  expect(evaluatePermission(member, { action: "event.manage", context: personal })).toBe(true)
  const may = (action: "comment.edit" | "comment.delete", authorId: string, actor = member) =>
    evaluatePermission(actor, { action, context: { parent: personal, comment: { authorId } } })
  expect([may("comment.edit", "member"), may("comment.delete", "member")]).toEqual([true, true])
  expect([may("comment.edit", "other"), may("comment.delete", "other")]).toEqual([false, false])
  expect(may("comment.delete", "other", { ...member, isAdmin: true })).toBe(true)
  expect(may("comment.edit", "other", { ...member, isAdmin: true })).toBe(false)
})
