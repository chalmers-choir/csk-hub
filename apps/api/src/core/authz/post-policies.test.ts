import { describe, expect, test } from "bun:test"
import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type {
  AuthorizationActor,
  PostAddress,
  PostAttributes,
  PostAudienceTarget,
  PostGroupAttributes,
  PostRelationships
} from "./model"
import { evaluatePermission } from "./policy-registry"

const today = stockholmToday()

/** KK and MK are Choirs with Sections; the Board and the gig group are for all of CSK, the committee is KK's own. */
const groups: PostGroupAttributes[] = [
  { id: "KK", type: GroupType.Choir, active: true, choirId: null, organisationYear: null },
  { id: "KK sopranos", type: GroupType.Section, active: true, choirId: "KK", organisationYear: null },
  { id: "KK basses", type: GroupType.Section, active: true, choirId: "KK", organisationYear: null },
  { id: "MK", type: GroupType.Choir, active: true, choirId: null, organisationYear: null },
  { id: "MK basses", type: GroupType.Section, active: true, choirId: "MK", organisationYear: null },
  { id: "Board", type: GroupType.Board, active: true, choirId: null, organisationYear: null },
  { id: "Gig group", type: GroupType.GigGroup, active: true, choirId: null, organisationYear: null },
  { id: "KK committee", type: GroupType.Other, active: true, choirId: "KK", organisationYear: null }
]

type Person = { actor: AuthorizationActor; relationships: PostRelationships }

function person(
  userId: string,
  {
    memberOf = [],
    represents = [],
    isAdmin = false,
    isFormer = false
  }: { memberOf?: string[]; represents?: string[]; isAdmin?: boolean; isFormer?: boolean }
): Person {
  const memberships = [...memberOf, ...represents].map((groupId) => ({
    userId,
    groupId,
    voice: groupId.endsWith("basses") ? ("B2" as const) : null,
    startDate: "2026-01-01" as const,
    endDate: null
  }))
  const positionAppointments = represents.map((contextGroupId) => ({
    userId,
    contextGroupId,
    positionCode: PositionCode.GigLeader,
    startDate: "2026-01-01" as const,
    endDate: null
  }))
  return {
    actor: { userId, isAdmin },
    relationships: { today, associationStatus: isFormer ? "former" : null, groups, memberships, positionAppointments }
  }
}

function withGroupArchived({ actor, relationships }: Person, groupId: string): Person {
  const archived = groups.map((group) => (group.id === groupId ? { ...group, active: false } : group))
  return { actor, relationships: { ...relationships, groups: archived } }
}

const author = person("author", { memberOf: ["KK"] })
const singer = person("singer", { memberOf: ["KK", "KK basses"] })
const outsider = person("outsider", {})
const former = person("former", { isFormer: true })
const admin = person("admin", { isAdmin: true })
/** Represents the gig group now. The author did when they wrote the Post. */
const representative = person("representative", { represents: ["Gig group"] })

const personal = { publisherGroupId: null }
const fromGigGroup = { publisherGroupId: "Gig group" }

function draft(overrides: Partial<PostAttributes> = {}): PostAttributes {
  return {
    id: "post",
    authorId: "author",
    publisherGroupId: null,
    audienceAll: false,
    audienceMembership: EVERY_STATUS,
    visibility: NOBODY_ELSE,
    status: "Draft",
    firstPublishedAt: null,
    ...overrides
  }
}
function published(overrides: Partial<PostAttributes> = {}) {
  return draft({ status: "Published", firstPublishedAt: new Date(), ...overrides })
}
/** A personal Post goes back to being its author's Draft. */
function recalled(overrides: Partial<PostAttributes> = {}) {
  const status = overrides.publisherGroupId ? "Recalled" : "Draft"
  return draft({ status, firstPublishedAt: new Date(), ...overrides })
}

type Action = "read" | "readAttribution" | "update" | "publish" | "unpublish" | "discard" | "pin"

function can(
  { actor, relationships }: Person,
  action: Action,
  post: PostAttributes,
  targets: PostAudienceTarget[] = []
) {
  return evaluatePermission(actor, { action: `post.${action}`, context: { post, targets, relationships } })
}

/** Everything the person may do with the Post, to compare with the whole list at once. */
function allowed(who: Person, post: PostAttributes, targets: PostAudienceTarget[] = []) {
  const actions: Action[] = ["read", "update", "publish", "unpublish", "discard"]
  return actions.filter((action) => can(who, action, post, targets))
}

function to(groupId: string): PostAudienceTarget {
  return { groupId }
}

const toWhoeverCanSingB2: PostAudienceTarget = { groupId: null, voiceCapability: "B2" }
const namingNothing: PostAudienceTarget = { groupId: null }

describe("a personal Post", () => {
  test("can be written by anyone who is signed in", () => {
    expect(evaluatePermission(outsider.actor, { action: "post.create" })).toBe(true)
    expect(evaluatePermission(null, { action: "post.create" })).toBe(false)
  })

  test("is its author's alone as a Draft, also from Admins", () => {
    expect(allowed(author, draft())).toEqual(["read", "update", "publish", "discard"])
    expect(allowed(singer, draft())).toEqual([])
    expect(allowed(admin, draft())).toEqual([])
  })

  test("is edited and recalled by its author and by Admins once published", () => {
    expect(allowed(author, published())).toEqual(["read", "update", "unpublish"])
    expect(allowed(admin, published())).toEqual(["read", "update", "unpublish"])
    expect(allowed(representative, published())).toEqual([])
  })

  test("is its author's alone again after being recalled", () => {
    expect(allowed(author, recalled())).toEqual(["read", "update", "publish", "discard"])
    expect(allowed(admin, recalled())).toEqual([])
  })

  test("stays with Admins when its author has been erased", () => {
    const orphaned = published({ authorId: null })
    expect(can(author, "update", orphaned)).toBe(false)
    expect(can(admin, "update", orphaned)).toBe(true)
  })
})

describe("a Group's Post", () => {
  test("is its author's alone as a Draft, also from the Group and Admins", () => {
    expect(allowed(author, draft(fromGigGroup))).toEqual(["read", "update", "discard"])
    expect(allowed(representative, draft(fromGigGroup))).toEqual([])
    expect(allowed(admin, draft(fromGigGroup))).toEqual([])
  })

  test("follows whoever represents the Group now, not whoever wrote it", () => {
    expect(allowed(representative, published(fromGigGroup))).toEqual(["read", "update", "unpublish"])
    expect(allowed(admin, published(fromGigGroup))).toEqual(["read", "update", "unpublish"])
    expect(allowed(author, published(fromGigGroup))).toEqual([])
  })

  test("can be edited and republished after being recalled, but never discarded", () => {
    for (const manager of [representative, admin]) {
      expect(allowed(manager, recalled(fromGigGroup))).toEqual(["read", "update", "publish"])
    }
  })

  test("stays with Admins when the Group is archived, and can't be republished", () => {
    const formerRepresentative = withGroupArchived(representative, "Gig group")
    expect(allowed(formerRepresentative, published(fromGigGroup))).toEqual([])

    const archivist = withGroupArchived(admin, "Gig group")
    expect(allowed(archivist, published(fromGigGroup))).toEqual(["read", "update", "unpublish"])
    expect(allowed(archivist, recalled(fromGigGroup))).toEqual(["read", "update"])
  })

  test("passes to this year's Group of the same type when its year is over", () => {
    const thisYear = currentOrganisationYear(today)
    const committee = { type: GroupType.SocialCommittee, active: true, choirId: null }
    const committees = [
      { ...committee, id: "Last year", organisationYear: thisYear - 1 },
      { ...committee, id: "This year", organisationYear: thisYear }
    ]
    const inCommittee = (groupId: string) => {
      const { actor, relationships } = person("helper", { memberOf: [groupId] })
      return { actor, relationships: { ...relationships, groups: [...groups, ...committees] } }
    }
    const newHelper = inCommittee("This year")
    const formerHelper = inCommittee("Last year")
    const fromLastYear = { publisherGroupId: "Last year" }

    expect(allowed(newHelper, published(fromLastYear))).toEqual(["read", "update", "unpublish"])
    expect(allowed(newHelper, recalled(fromLastYear))).toEqual(["read", "update"])
    expect(allowed(formerHelper, published(fromLastYear))).toEqual([])

    const retarget = { ...fromLastYear, targets: [to("MK")] }
    expect(mayAddress(newHelper, retarget, { post: published(fromLastYear), publishing: false })).toBe(true)
    expect(mayPublish(newHelper, retarget)).toBe(false)
    expect(mayPublish(newHelper, { ...retarget, publisherGroupId: "This year" })).toBe(true)
  })

  test("shows who wrote it only to those who manage the Group's Posts", () => {
    const post = published({ ...fromGigGroup, audienceAll: true })
    expect(can(representative, "readAttribution", post)).toBe(true)
    expect(can(admin, "readAttribution", post)).toBe(true)
    expect(can(singer, "readAttribution", post)).toBe(false)
    expect(can(author, "readAttribution", post)).toBe(false)

    expect(can(singer, "readAttribution", published({ audienceAll: true }))).toBe(true)
    expect(can(admin, "readAttribution", draft(fromGigGroup))).toBe(false)
  })
})

test("nobody can do anything with a discarded or missing Post", () => {
  const discarded = draft({ status: "Discarded" })
  for (const who of [author, admin]) {
    expect(allowed(who, discarded)).toEqual([])
    expect(evaluatePermission(who.actor, { action: "post.read", context: { post: null } })).toBe(false)
  }
})

describe("reading a published Post", () => {
  const reads = (who: Person, ...targets: PostAudienceTarget[]) => can(who, "read", published(fromGigGroup), targets)

  test("is for everyone when it is addressed to everyone", () => {
    expect(can(outsider, "read", published({ audienceAll: true }))).toBe(true)
    expect(reads(outsider)).toBe(false)
  })

  test("leaves out Former members when it is addressed to everyone, unless it includes them", () => {
    const toCurrentMembers = { audienceAll: true, audienceMembership: { ...EVERY_STATUS, former: false } }
    expect(can(former, "read", published(toCurrentMembers))).toBe(false)
    expect(can(former, "read", published({ ...toCurrentMembers, authorId: "former" }))).toBe(true)
    expect(can(former, "read", published({ audienceAll: true }))).toBe(true)
  })

  test("is for the members of a Group it is addressed to", () => {
    expect(reads(singer, to("KK"))).toBe(true)
    expect(reads(singer, to("KK basses"))).toBe(true)
    expect(reads(singer, to("KK sopranos"))).toBe(false)
    expect(reads(singer, to("MK"))).toBe(false)
  })

  test("takes only one matching Target", () => {
    expect(reads(singer, to("MK"), to("KK"))).toBe(true)
  })

  test("is for whoever can sing a Voice capability", () => {
    const { actor, relationships } = singer
    const withB2 = { actor, relationships: { ...relationships, voiceCapabilities: ["B2" as const] } }
    expect(reads(withB2, toWhoeverCanSingB2)).toBe(true)
    expect(reads(singer, toWhoeverCanSingB2)).toBe(false)
    expect(reads(singer, namingNothing)).toBe(false)
  })

  test("ends with the Membership, but not when the Group is archived", () => {
    const { actor, relationships } = singer
    const memberships = relationships.memberships.map((membership) => ({ ...membership, endDate: today }))
    expect(reads({ actor, relationships: { ...relationships, memberships } }, to("KK"))).toBe(false)

    expect(reads(withGroupArchived(singer, "KK"), to("KK"))).toBe(true)
  })
})

/** Whether the person may publish this. `post` is null for a new Post. */
function mayPublish(who: Person, proposed: Partial<PostAddress>, post: PostAttributes | null = null) {
  return mayAddress(who, proposed, { post, publishing: true })
}

function mayAddress(
  { actor, relationships }: Person,
  proposed: Partial<PostAddress>,
  context: { post: PostAttributes | null; publishing: boolean; targets?: PostAudienceTarget[] }
) {
  const address = {
    publisherGroupId: null,
    audienceAll: false,
    audienceMembership: EVERY_STATUS,
    visibility: NOBODY_ELSE,
    targets: [],
    ...proposed
  }
  return evaluatePermission(actor, {
    action: "post.address",
    context: { relationships, proposed: address, ...context }
  })
}

describe("choosing the publisher", () => {
  const toEveryone = { audienceAll: true }

  test("takes a current Position in a gig group; an Admin may publish as any", () => {
    const asGigGroup = { ...toEveryone, ...fromGigGroup }
    expect(mayPublish(representative, asGigGroup)).toBe(true)
    expect(mayPublish(admin, asGigGroup)).toBe(true)
    expect(mayPublish(person("member", { memberOf: ["Gig group"] }), asGigGroup)).toBe(false)
    expect(mayPublish(representative, { ...toEveryone, publisherGroupId: "Board" })).toBe(false)

    const { actor, relationships } = representative
    const positionAppointments = relationships.positionAppointments.map((held) => ({ ...held, endDate: today }))
    expect(mayPublish({ actor, relationships: { ...relationships, positionAppointments } }, asGigGroup)).toBe(false)
  })

  test("takes only Membership in a committee", () => {
    const asCommittee = { ...toEveryone, publisherGroupId: "KK committee" }
    expect(mayPublish(person("helper", { memberOf: ["KK committee"] }), asCommittee)).toBe(true)
    expect(mayPublish(singer, asCommittee)).toBe(false)
  })

  test("never allows a Choir or an archived Group, even for an Admin", () => {
    expect(mayPublish(person("conductor", { represents: ["KK"] }), { ...toEveryone, publisherGroupId: "KK" })).toBe(
      false
    )
    expect(mayPublish(admin, { ...toEveryone, publisherGroupId: "KK" })).toBe(false)
    expect(mayPublish(withGroupArchived(admin, "Gig group"), { ...toEveryone, ...fromGigGroup })).toBe(false)
  })

  test("is settled by the first publication, also after being recalled", () => {
    expect(mayPublish(admin, { ...toEveryone, ...personal }, published(fromGigGroup))).toBe(false)
    expect(
      mayPublish(person("author", { represents: ["Gig group"] }), { ...toEveryone, ...fromGigGroup }, recalled())
    ).toBe(false)
  })

  test("doesn't stop an Admin from editing an archived Group's published Post", () => {
    const archivist = withGroupArchived(admin, "Gig group")
    const context = { post: published(fromGigGroup), publishing: false }
    expect(mayAddress(archivist, { ...fromGigGroup, targets: [to("MK")] }, context)).toBe(true)
  })
})

describe("choosing the audience", () => {
  test("is open to everyone for all of CSK or for a Voice capability across it", () => {
    expect(mayPublish(outsider, { audienceAll: true })).toBe(true)
    expect(mayPublish(outsider, { targets: [toWhoeverCanSingB2] })).toBe(true)
    expect(mayPublish(outsider, { targets: [namingNothing] })).toBe(false)
  })

  test("may wait while the Post is a Draft, but is needed to publish", () => {
    expect(mayAddress(author, {}, { post: null, publishing: false })).toBe(true)
    expect(mayPublish(author, {})).toBe(false)
    expect(mayAddress(author, {}, { post: published(), publishing: false })).toBe(false)
  })

  test("is everyone in CSK or Targets of one kind, even for an Admin", () => {
    expect(mayPublish(admin, { targets: [to("KK"), to("MK")] })).toBe(true)
    expect(mayPublish(admin, { targets: [to("KK"), to("KK sopranos")] })).toBe(false)
    expect(mayPublish(admin, { targets: [to("KK"), toWhoeverCanSingB2] })).toBe(false)
    expect(mayPublish(admin, { audienceAll: true, targets: [to("KK")] })).toBe(false)
  })

  test("covers your own Groups and every Section in your own Choir", () => {
    expect(mayPublish(author, { targets: [to("KK")] })).toBe(true)
    expect(mayPublish(author, { targets: [to("KK sopranos")] })).toBe(true)

    for (const groupId of ["MK", "MK basses", "KK committee", "unknown"]) {
      expect(mayPublish(author, { targets: [to(groupId)] })).toBe(false)
    }
    expect(mayPublish(author, { targets: [to("KK sopranos"), to("MK basses")] })).toBe(false)
  })

  test("covers every Choir when publishing as a Group for all of CSK", () => {
    const busy = person("busy", { represents: ["Gig group", "KK committee"] })
    expect(mayPublish(busy, { ...fromGigGroup, targets: [to("MK")] })).toBe(true)
    expect(mayPublish(busy, { ...fromGigGroup, targets: [to("MK basses")] })).toBe(false)

    expect(mayPublish(busy, { publisherGroupId: "KK committee", targets: [to("MK")] })).toBe(false)
    expect(mayPublish(busy, { ...personal, targets: [to("MK")] })).toBe(false)
  })

  test("covers every active Group for the sitting Board, whoever they publish as", () => {
    const chair = person("chair", { represents: ["Board", "Gig group"] })
    const toMkBasses = { targets: [to("MK basses")] }
    expect(mayPublish(chair, { publisherGroupId: "Board", ...toMkBasses })).toBe(true)
    expect(mayPublish(chair, { ...fromGigGroup, ...toMkBasses })).toBe(true)
    expect(mayPublish(chair, { ...personal, ...toMkBasses })).toBe(true)
    expect(mayPublish(withGroupArchived(chair, "MK basses"), { publisherGroupId: "Board", ...toMkBasses })).toBe(false)
  })

  test("covers every active Group for an Admin", () => {
    expect(mayPublish(admin, { targets: [to("MK basses")] })).toBe(true)
    expect(mayPublish(withGroupArchived(admin, "MK basses"), { targets: [to("MK basses")] })).toBe(false)
  })

  test("may stay as it was when an author who has left edits the text, but not when they republish", () => {
    const formerMember = person("author", {})
    const post = published()
    const targets = [to("KK basses"), to("KK sopranos")]
    const edit = (proposed: PostAudienceTarget[]) =>
      mayAddress(formerMember, { targets: proposed }, { post, targets, publishing: false })

    expect(edit(targets)).toBe(true)
    expect(edit(targets.toReversed())).toBe(true)
    expect(edit([to("MK basses"), to("KK sopranos")])).toBe(false)
    expect(edit([to("KK basses")])).toBe(false)
    expect(mayAddress(formerMember, { targets }, { post: recalled(), targets, publishing: true })).toBe(false)
  })

  test("is only for those who may edit the Post", () => {
    expect(mayPublish(singer, { targets: [to("KK")] }, draft())).toBe(false)
  })
})

describe("pinning a Post", () => {
  const conductor = person("conductor", { memberOf: ["KK"] })
  const conducting: Person = {
    ...conductor,
    relationships: {
      ...conductor.relationships,
      positionAppointments: [
        {
          userId: "conductor",
          contextGroupId: "KK",
          positionCode: PositionCode.Conductor,
          startDate: "2026-01-01",
          endDate: null
        }
      ]
    }
  }
  const boardMember = person("board member", { memberOf: ["Board"] })
  const forCsk = published({ audienceAll: true })

  test("is for the Board with all of CSK, a Conductor with their Choir, and an Admin with both", () => {
    expect(can(boardMember, "pin", forCsk)).toBe(true)
    expect(can(boardMember, "pin", published(), [to("KK")])).toBe(false)
    expect(can(conducting, "pin", published(), [to("KK")])).toBe(true)
    expect(can(conducting, "pin", published(), [to("MK")])).toBe(false)
    expect(can(conducting, "pin", forCsk)).toBe(false)
    expect(can(admin, "pin", forCsk)).toBe(true)
    expect(can(admin, "pin", published(), [to("MK")])).toBe(true)
    expect(can(author, "pin", published(), [to("KK")])).toBe(false)
  })

  test("needs a published Post for all of CSK or one whole Choir, also from an Admin", () => {
    expect(can(admin, "pin", recalled({ audienceAll: true }))).toBe(false)
    const others: PostAudienceTarget[][] = [
      [toWhoeverCanSingB2],
      [{ groupId: null, pastGroupType: GroupType.Board }],
      [to("KK basses")],
      [to("Gig group")],
      [to("KK"), to("MK")]
    ]
    for (const targets of others) expect(can(admin, "pin", published(), targets)).toBe(false)
  })

  test("needs an audience that includes active members", () => {
    const statuses = (active: boolean, passive: boolean, former: boolean) =>
      published({ audienceAll: true, audienceMembership: { active, passive, former } })
    expect(can(admin, "pin", statuses(true, false, false))).toBe(true)
    expect(can(admin, "pin", statuses(true, true, true))).toBe(true)
    expect(can(admin, "pin", statuses(false, true, false))).toBe(false)
    expect(can(admin, "pin", statuses(false, true, true))).toBe(false)
  })
})

test("comment authors must still be readers, and representatives and Admins moderate without editing", () => {
  const check = (who: Person, post: PostAttributes | null, authorId: string | null) => {
    const parent = { post, relationships: who.relationships, targets: post?.audienceAll ? [] : [to("KK")] }
    const context = { parent, comment: { authorId } }
    return [
      evaluatePermission(who.actor, { action: "discussion.access", context: parent }),
      evaluatePermission(who.actor, { action: "comment.edit", context }),
      evaluatePermission(who.actor, { action: "comment.delete", context })
    ]
  }
  const news = published(fromGigGroup)
  expect(check(singer, news, "singer")).toEqual([true, true, true])
  expect(check(singer, news, "other")).toEqual([true, false, false])
  expect(check(representative, news, "singer")).toEqual([true, false, true])
  expect(check(author, news, "singer")).toEqual([true, false, false])
  const personalPost = published({ ...personal, audienceAll: true })
  expect(check(author, personalPost, "singer")).toEqual([true, false, false])
  expect(check(author, personalPost, "author")).toEqual([true, true, true])
  expect(check(representative, personalPost, "singer")).toEqual([true, false, false])
  expect(check(admin, personalPost, "singer")).toEqual([true, false, true])
  expect(check(admin, news, null)).toEqual([true, false, true])
  expect(check(outsider, news, "outsider")).toEqual([false, false, false])
  expect(check(former, published({ audienceAll: true }), "former")).toEqual([true, true, true])
  for (const hidden of [null, draft(), recalled(fromGigGroup)])
    expect(check(admin, hidden, "admin")).toEqual([false, false, false])
})
