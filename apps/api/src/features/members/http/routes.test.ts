import { afterAll, expect, test } from "bun:test"
import { getMemberHistory, getMemberProfile, getProfileEditor, listMembers, updateProfile } from "@csk-hub/api-client"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  type OrgStructureResult,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { associationMembership } from "@/core/db/schema/association-membership"
import { conversation, directConversation } from "@/core/db/schema/messaging"
import {
  appointPosition,
  createChoir,
  createOrganisationGroup,
  leaveChoir,
  placeSinger
} from "@/features/org-structure"

const database = await createTestDatabase()
afterAll(() => database?.drop())

function success<T>(result: OrgStructureResult<T>): T {
  if (!result.success) throw new Error(result.error)
  return result.data
}

describeWithDatabase("Member directory and profiles over HTTP", database, (t) => {
  const hub = createApiHarness(t)
  const unique = () => crypto.randomUUID().slice(0, 8)

  async function signedIn(options?: Parameters<typeof hub.createMember>[0]) {
    const { member, cookie } = await hub.signedIn(options)
    return { member, cookie, client: hub.client(cookie) }
  }

  test("lists other active members with what they sing as, searching by name", async () => {
    const tag = unique()
    const viewer = await signedIn({ name: `Viewer ${tag}` })
    const alto = await hub.createMember({ name: `Alto ${tag}` })
    await t.db.insert(associationMembership).values({ userId: alto.id, status: "passive", startDate: "2024-08-20" })
    const inactive = await hub.createMember({ name: `Gone ${tag}` })
    await hub.setAccount(inactive.id, { banned: true })
    const choir = success(
      await createChoir(t.db, {
        name: `KK${tag}`,
        sections: [{ voice: "S" }, { voice: "A" }, { voice: "T" }, { voice: "B" }]
      })
    )
    success(await placeSinger(t.db, { userId: alto.id, choirId: choir.choirId, voice: "A2", startDate: "2024-08-20" }))

    const { data, response } = await listMembers({ client: viewer.client, query: { query: tag } })

    expect(response?.status).toBe(200)
    expect(response?.headers.get("cache-control")).toBe("private, no-store")
    expect(data).toEqual({
      query: tag,
      sections: expect.arrayContaining([`KK${tag}A2`]),
      page: 1,
      totalPages: 1,
      total: 1,
      items: [
        {
          id: alto.id,
          name: `Alto ${tag}`,
          username: null,
          image: null,
          associationStatus: "passive",
          choirs: [{ id: choir.choirId, name: `KK${tag}`, singsAs: `KK${tag}A2` }]
        }
      ]
    })
  })

  test("filters by current singer division through the generated API client", async () => {
    const tag = unique()
    const viewer = await signedIn()
    const alto = await hub.createMember({ name: `Alto ${tag}` })
    const other = await hub.createMember({ name: `Other ${tag}` })
    const choir = success(
      await createChoir(t.db, {
        name: `DK${tag}`,
        sections: [{ voice: "S" }, { voice: "A" }, { voice: "T" }, { voice: "B" }]
      })
    )
    success(await placeSinger(t.db, { userId: alto.id, choirId: choir.choirId, voice: "A2", startDate: "2024-08-20" }))
    success(await placeSinger(t.db, { userId: other.id, choirId: choir.choirId, voice: "A1", startDate: "2024-08-20" }))
    const section = `DK${tag}A2`
    const filtered = await listMembers({ client: viewer.client, query: { query: tag, section } })
    expect(filtered.response?.status).toBe(200)
    expect(filtered.data?.total).toBe(1)
    expect(filtered.data?.items.map(({ id }) => id)).toEqual([alto.id])
    expect(filtered.data?.sections).toEqual(expect.arrayContaining([`DK${tag}A1`, section]))
    const malformed = await listMembers({ client: viewer.client, query: { section: "bad" } })
    expect(malformed.response?.status).toBe(400)
  })

  test("shows another member's profile without their email or edit permission", async () => {
    const viewer = await signedIn()
    const member = await hub.createMember({ name: "Tenor Tor" })

    const { data, response } = await getMemberProfile({ client: viewer.client, path: { memberId: member.id } })

    expect(response?.status).toBe(200)
    expect(response?.headers.get("cache-control")).toBe("private, no-store")
    expect(data?.profile).toMatchObject({ id: member.id, name: "Tenor Tor", email: null, isOwn: false })
    expect(data?.permissions).toEqual({ canEdit: false, canReadEmail: false, canMessage: true })
    expect(data?.messageConversationId).toBeNull()
  })

  test("links an existing Direct Conversation with the member, and none for oneself", async () => {
    const viewer = await signedIn()
    const member = await hub.createMember()
    const [created] = await t.db.insert(conversation).values({ kind: "direct" }).returning({ id: conversation.id })
    const [firstMemberId, secondMemberId] = [viewer.member.id, member.id].sort()
    await t.db.insert(directConversation).values({ conversationId: created.id, firstMemberId, secondMemberId })

    const other = await getMemberProfile({ client: viewer.client, path: { memberId: member.id } })
    const own = await getMemberProfile({ client: viewer.client, path: { memberId: viewer.member.id } })

    expect(other.data?.messageConversationId).toBe(created.id)
    expect(own.data?.messageConversationId).toBeNull()
  })

  test("shows the caller's own profile with their email and edit permission", async () => {
    const viewer = await signedIn({ name: "Own Olga" })

    const { data } = await getMemberProfile({ client: viewer.client, path: { memberId: viewer.member.id } })

    expect(data?.profile).toMatchObject({ id: viewer.member.id, email: viewer.member.email, isOwn: true })
    expect(data?.permissions).toEqual({ canEdit: true, canReadEmail: true, canMessage: false })
  })

  test("gives an Admin no implicit right to another member's email or profile editor", async () => {
    const admin = await signedIn({ role: "admin" })
    const member = await hub.createMember()

    const profile = await getMemberProfile({ client: admin.client, path: { memberId: member.id } })
    const editor = await getProfileEditor({ client: admin.client, path: { memberId: member.id } })
    const save = await updateProfile({ client: admin.client, path: { memberId: member.id }, body: { voices: ["B1"] } })

    expect(profile.data?.profile.email).toBeNull()
    expect(profile.data?.permissions).toMatchObject({ canEdit: false, canReadEmail: false })
    expect(editor.response?.status).toBe(403)
    expect(save.response?.status).toBe(403)
    expect(save.error).toEqual({ code: "FORBIDDEN" })
    expect(
      (await getMemberProfile({ client: admin.client, path: { memberId: member.id } })).data?.profile
    ).toMatchObject({ capabilities: [] })
  })

  test("shows any member's history to other members, past periods included", async () => {
    const tag = unique()
    const viewer = await signedIn()
    const singer = await hub.createMember({ name: `Singer ${tag}` })
    const choir = success(
      await createChoir(t.db, {
        name: `HK${tag}`,
        sections: [{ voice: "S" }, { voice: "A" }, { voice: "T" }, { voice: "B" }]
      })
    )
    success(
      await placeSinger(t.db, { userId: singer.id, choirId: choir.choirId, voice: "B1", startDate: "2019-08-20" })
    )

    const { data, response } = await getMemberHistory({ client: viewer.client, path: { memberId: singer.id } })

    expect(response?.status).toBe(200)
    expect(data?.person).toEqual({ id: singer.id, name: `Singer ${tag}` })
    expect(data?.placements).toMatchObject([
      { choirId: choir.choirId, startDate: "2019-08-20", endDate: null, voices: [{ voice: "B1" }] }
    ])
  })

  test("hides inactive and unknown members behind 404", async () => {
    const viewer = await signedIn()
    const inactive = await hub.createMember()
    await hub.setAccount(inactive.id, { banned: true })

    for (const memberId of [inactive.id, crypto.randomUUID(), "missing"]) {
      const profile = await getMemberProfile({ client: viewer.client, path: { memberId } })
      const save = await updateProfile({ client: viewer.client, path: { memberId }, body: { voices: [] } })
      const history = await getMemberHistory({ client: viewer.client, path: { memberId } })
      expect(profile.response?.status).toBe(404)
      expect(history.response?.status).toBe(404)
      expect(profile.error).toEqual({ code: "NOT_FOUND" })
      expect(save.response?.status).toBe(404)
    }
  })

  test("saves the caller's voices in canonical order and shows them on the profile", async () => {
    const viewer = await signedIn()
    const path = { memberId: viewer.member.id }

    const saved = await updateProfile({ client: viewer.client, path, body: { voices: ["B1", "T2"] } })
    const editor = await getProfileEditor({ client: viewer.client, path })
    const profile = await getMemberProfile({ client: viewer.client, path })

    expect(saved.response?.status).toBe(200)
    expect(saved.data).toEqual({ voices: ["T2", "B1"], placed: [] })
    expect(editor.data).toEqual({ voices: ["T2", "B1"], placed: [] })
    expect(profile.data?.profile.capabilities).toEqual(["T2", "B1"])
  })

  test("keeps the Voice a singer is placed in until they have left", async () => {
    const viewer = await signedIn()
    const userId = viewer.member.id
    const path = { memberId: userId }
    const name = `KK${unique()}`
    const sections = (["S", "A", "T", "B"] as const).map((voice) => ({ voice }))
    const { choirId } = success(await createChoir(t.db, { name, sections }))
    success(await placeSinger(t.db, { userId, choirId, voice: "B2", startDate: "2024-08-20" }))
    const placed = [{ voice: "B2" as const, singsAs: `${name}B2` }]

    expect((await getProfileEditor({ client: viewer.client, path })).data).toEqual({ voices: ["B2"], placed })
    const whilePlaced = await updateProfile({ client: viewer.client, path, body: { voices: ["B1"] } })
    expect(whilePlaced.data).toEqual({ voices: ["B1", "B2"], placed })

    success(await leaveChoir(t.db, { userId, choirId, endDate: stockholmToday() }))
    const afterLeaving = await updateProfile({ client: viewer.client, path, body: { voices: ["B1"] } })
    expect(afterLeaving.data).toEqual({ voices: ["B1"], placed: [] })
  })

  test("refuses undeclared voices without changing the saved ones", async () => {
    const viewer = await signedIn()
    const path = { memberId: viewer.member.id }
    await updateProfile({ client: viewer.client, path, body: { voices: ["A1"] } })

    const { response, error } = await updateProfile({
      client: viewer.client,
      path,
      body: { voices: ["B3"] as unknown as ["B1"] }
    })

    expect(response?.status).toBe(400)
    expect(error).toMatchObject({ code: "VALIDATION_FAILED" })
    expect((await getProfileEditor({ client: viewer.client, path })).data).toEqual({ voices: ["A1"], placed: [] })
  })

  test("refuses a profile edit without Hub's Origin", async () => {
    const viewer = await signedIn()
    const path = `/api/v1/members/${viewer.member.id}/profile`

    const crossSite = await hub.request(path, {
      method: "PUT",
      cookie: viewer.cookie,
      origin: "https://evil.example",
      body: { voices: ["B1"] }
    })
    const missing = await hub.request(path, {
      method: "PUT",
      cookie: viewer.cookie,
      origin: null,
      body: { voices: ["B1"] }
    })

    expect(crossSite.status).toBe(403)
    expect(missing.status).toBe(403)
    expect((await getProfileEditor({ client: viewer.client, path: { memberId: viewer.member.id } })).data).toEqual({
      voices: [],
      placed: []
    })
  })

  test("names Groups and Positions with locale-neutral label parts", async () => {
    const holder = await signedIn()
    const tag = unique()
    const choir = success(
      await createChoir(t.db, {
        name: `MK${tag}`,
        sections: [{ voice: "T1" }, { voice: "T2" }, { voice: "B1" }, { voice: "B2" }]
      })
    )
    success(
      await placeSinger(t.db, {
        userId: holder.member.id,
        choirId: choir.choirId,
        voice: "B2",
        startDate: "2024-08-20"
      })
    )
    const year = currentOrganisationYear(stockholmToday())
    const board = success(
      await createOrganisationGroup(
        t.db,
        { name: `Board ${tag}`, type: GroupType.Board, organisationYear: year },
        "4000-10-22"
      )
    )
    const social = success(
      await createOrganisationGroup(
        t.db,
        { name: `Social ${tag}`, type: GroupType.SocialCommittee, organisationYear: year },
        "4000-10-22"
      )
    )
    const appointment = success(
      await appointPosition(t.db, {
        userId: holder.member.id,
        positionCode: PositionCode.SocialCoordinator,
        contextGroupId: board.id,
        startDate: `${year}-07-01`
      })
    )

    const { data } = await getMemberProfile({ client: holder.client, path: { memberId: holder.member.id } })

    const boardLabel = { type: GroupType.Board, organisationYear: year, choirName: null, sectionVoice: null }
    expect(data?.profile.choirs).toMatchObject([
      {
        groupId: choir.choirId,
        label: { type: GroupType.Choir, name: `MK${tag}`, organisationYear: null },
        startDate: "2024-08-20",
        section: { label: { type: GroupType.Section, choirName: `MK${tag}`, sectionVoice: "B2" }, voice: "B2" }
      }
    ])
    const socialLabel = { ...boardLabel, type: GroupType.SocialCommittee }
    expect(data?.profile.groups).toHaveLength(2)
    expect(data?.profile.groups.find((group) => group.groupId === board.id)).toMatchObject({
      label: boardLabel,
      positions: [{ id: appointment.id, positionCode: PositionCode.SocialCoordinator }]
    })
    expect(data?.profile.groups.find((group) => group.groupId === social.id)?.label).toMatchObject(socialLabel)
    expect(data?.profile.positions).toMatchObject([
      {
        id: appointment.id,
        positionCode: PositionCode.SocialCoordinator,
        context: { groupId: board.id, label: boardLabel }
      }
    ])
    expect(data?.profile.positions[0].groups.map((group) => group.groupId).sort()).toEqual([board.id, social.id].sort())
  })

  test("applies a deactivation to the very next request", async () => {
    const viewer = await signedIn()
    const path = { memberId: viewer.member.id }
    expect((await getMemberProfile({ client: viewer.client, path })).response?.status).toBe(200)

    await hub.setAccount(viewer.member.id, { banned: true })

    for (const result of [
      await getMemberProfile({ client: viewer.client, path }),
      await listMembers({ client: viewer.client }),
      await getProfileEditor({ client: viewer.client, path }),
      await updateProfile({ client: viewer.client, path, body: { voices: ["B1"] } })
    ]) {
      expect(result.response?.status).toBe(401)
      expect(result.error).toEqual({ code: "UNAUTHENTICATED" })
    }
  })

  test("hides a member deactivated since the caller's last request", async () => {
    const viewer = await signedIn()
    const tag = unique()
    const member = await hub.createMember({ name: `Leaving ${tag}` })
    expect((await listMembers({ client: viewer.client, query: { query: tag } })).data?.total).toBe(1)

    await hub.setAccount(member.id, { banned: true })

    expect((await listMembers({ client: viewer.client, query: { query: tag } })).data?.total).toBe(0)
    expect((await getMemberProfile({ client: viewer.client, path: { memberId: member.id } })).response?.status).toBe(
      404
    )
  })

  test("refuses signed-out callers", async () => {
    const { response, error } = await listMembers({ client: hub.client() })

    expect(response?.status).toBe(401)
    expect(error).toEqual({ code: "UNAUTHENTICATED" })
  })
})
