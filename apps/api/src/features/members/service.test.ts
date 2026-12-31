import { afterAll, describe, expect, test } from "bun:test"
import type { OrgStructureResult } from "@csk-hub/shared/core/org-structure"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { Voice } from "@csk-hub/shared/features/voice/model"
import { count, eq } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import { conversation, directConversation } from "@/core/db/schema/messaging"
import { findDirectConversation } from "@/features/messaging/reading"
import {
  addDirectMembership,
  appointPosition,
  archiveGroup,
  changeVoice,
  createChoir,
  createOrganisationGroup,
  placeSinger,
  renameGroup
} from "@/features/org-structure"
import { setVoiceCapabilities } from "@/features/voice"
import { createTestDatabase } from "../../../test/database"
import { DIRECTORY_PAGE_SIZE, getMemberProfile, InactiveViewerError, listMemberDirectory } from "./service"

const database = await createTestDatabase()

describe.skipIf(!database)("Member profile and directory reads", () => {
  if (!database) return
  const { db, drop } = database
  afterAll(drop)
  const unique = (name: string) => `${name} ${crypto.randomUUID()}`
  function success<T>(result: OrgStructureResult<T>): T {
    if (!result.success) throw new Error(result.error)
    return result.data
  }
  async function member(name = "Member", extra: { username?: string; banned?: boolean } = {}) {
    const id = crypto.randomUUID()
    await db.insert(user).values({ id, name, email: `${id}@example.com`, ...extra })
    return id
  }
  async function choir(name: string, voices: Voice[] = ["S", "A", "T", "B"]) {
    const sections = voices.map((voice) => ({ voice }))
    return success(await createChoir(db, { name: unique(name), sections }))
  }
  async function annualGroup(type: GroupType, organisationYear: number) {
    return success(await createOrganisationGroup(db, { type, organisationYear })).id
  }
  const ownProfile = (id: string, date?: string) => getMemberProfile(db, { viewerId: id, memberId: id, date })

  test("inactive and missing viewers are refused, including a viewer deactivated after sign-in", async () => {
    const viewer = await member()
    const target = await member()
    await db.update(user).set({ banned: true }).where(eq(user.id, viewer))
    await expect(getMemberProfile(db, { viewerId: viewer, memberId: target })).rejects.toBeInstanceOf(
      InactiveViewerError
    )
    await expect(listMemberDirectory(db, { viewerId: viewer })).rejects.toBeInstanceOf(InactiveViewerError)
    await expect(getMemberProfile(db, { viewerId: "missing", memberId: target })).rejects.toBeInstanceOf(
      InactiveViewerError
    )
    const active = await member()
    expect(await getMemberProfile(db, { viewerId: active, memberId: viewer })).toBeNull()
    expect(await getMemberProfile(db, { viewerId: active, memberId: "missing" })).toBeNull()
  })

  test("a profile shows each Choir with the Section and Voice sung there now", async () => {
    const singer = await member()
    const [kk, mk] = [await choir("KK"), await choir("MK", ["T1", "T2", "B1", "B2"])]
    success(await placeSinger(db, { userId: singer, choirId: kk.choirId, voice: "B1", startDate: "2023-08-20" }))
    success(await changeVoice(db, { userId: singer, choirId: kk.choirId, voice: "B2", date: "2025-09-01" }))
    success(await addDirectMembership(db, { userId: singer, groupId: mk.choirId, startDate: "2024-08-20" }))
    await setVoiceCapabilities(db, { userId: singer, voices: ["B1", "B2", "T1"] })

    const profile = await ownProfile(singer, "2026-10-01")
    expect(profile?.capabilities).toEqual(["T1", "B1", "B2"])
    expect(profile?.groups).toEqual([])
    expect(profile?.choirs).toHaveLength(2)
    expect(profile?.choirs.find(({ groupId }) => groupId === kk.choirId)).toMatchObject({
      startDate: "2023-08-20",
      section: { voice: "B2", startDate: "2025-09-01" }
    })
    expect(profile?.choirs.find(({ groupId }) => groupId === mk.choirId)).toMatchObject({
      startDate: "2024-08-20",
      section: null
    })
  })

  test("a Position shows in every Group it grants, until its year ends", async () => {
    const holder = await member()
    const board = await annualGroup(GroupType.Board, 2025)
    const committee = await annualGroup(GroupType.SocialCommittee, 2025)
    const { id } = success(
      await appointPosition(db, {
        userId: holder,
        positionCode: PositionCode.SocialCoordinator,
        contextGroupId: board,
        startDate: "2025-07-01"
      })
    )

    expect(await ownProfile(holder, "2025-06-30")).toMatchObject({ groups: [], positions: [] })
    const profile = await ownProfile(holder, "2026-06-30")
    expect(profile?.positions).toMatchObject([{ id, contextGroupId: board }])
    expect(profile?.positions[0]?.groupIds.toSorted()).toEqual([board, committee].sort())
    expect(profile?.groups.map(({ groupId }) => groupId).sort()).toEqual([board, committee].sort())
    for (const { positions } of profile?.groups ?? []) expect(positions).toMatchObject([{ id }])
    expect(await ownProfile(holder, "2026-07-01")).toMatchObject({ groups: [], positions: [] })
  })

  test("the same Position in two Choirs shows as two", async () => {
    const singer = await member()
    const committee = await annualGroup(GroupType.ConcertCommittee, 2026)
    const choirIds = [(await choir("MK")).choirId, (await choir("KK")).choirId]
    for (const choirId of choirIds) {
      success(await placeSinger(db, { userId: singer, choirId, voice: "B1", startDate: "2026-07-01" }))
      success(
        await appointPosition(db, {
          userId: singer,
          positionCode: PositionCode.ChoirConcertMaster,
          contextGroupId: choirId,
          organisationYear: 2026,
          startDate: "2026-07-01"
        })
      )
    }
    const profile = await ownProfile(singer, "2026-08-01")
    expect(profile?.positions.map(({ contextGroupId }) => contextGroupId).sort()).toEqual(choirIds.sort())
    expect(profile?.groups.find(({ groupId }) => groupId === committee)?.positions).toHaveLength(2)
  })

  test("an archived Group disappears from the profile, along with the Positions held there", async () => {
    const singer = await member()
    await setVoiceCapabilities(db, { userId: singer, voices: ["B1"] })
    const { id: groupId } = success(
      await createOrganisationGroup(db, { name: unique("Retired ensemble"), type: GroupType.GigGroup })
    )
    success(await addDirectMembership(db, { userId: singer, groupId, startDate: "2020-01-01", voice: "B1" }))
    const leader = { userId: singer, positionCode: PositionCode.GigLeader, contextGroupId: groupId }
    success(await appointPosition(db, { ...leader, startDate: "2020-02-01" }))
    expect(await ownProfile(singer)).toMatchObject({ groups: [{ groupId }], positions: [{ groupIds: [groupId] }] })

    success(await archiveGroup(db, groupId))
    expect(await ownProfile(singer)).toMatchObject({ groups: [], positions: [] })
  })

  test("the directory names a Section after its Choir, also once the Choir is renamed", async () => {
    const name = unique("Directory singer")
    const singer = await member(name)
    const { choirId } = await choir("KK")
    success(await placeSinger(db, { userId: singer, choirId, voice: "B2", startDate: "2024-08-01" }))
    success(await renameGroup(db, { groupId: choirId, name: "RKK" }))
    const { members } = await listMemberDirectory(db, { viewerId: await member(), query: name })
    expect(members).toMatchObject([{ id: singer, choirs: [{ id: choirId, name: "RKK", section: "RKKB" }] }])
  })

  test("directory paging is stable, includes unassigned Users, searches username literally and hides the viewer and inactive Users", async () => {
    const token = crypto.randomUUID()
    const viewer = await member(`Directory ${token} 00`)
    const ids = [viewer]
    for (let index = 1; index <= DIRECTORY_PAGE_SIZE + 1; index++)
      ids.push(await member(`Directory ${token} ${String(index).padStart(2, "0")}`))
    const inactive = await member(`Directory ${token} inactive`, { banned: true })
    const first = await listMemberDirectory(db, { viewerId: viewer, query: token })
    const second = await listMemberDirectory(db, { viewerId: viewer, query: token, page: 2 })
    expect(first.total).toBe(DIRECTORY_PAGE_SIZE + 1)
    expect(first.members.map((member) => member.id)).toEqual(ids.slice(1, DIRECTORY_PAGE_SIZE + 1))
    expect(second.members.map((member) => member.id)).toEqual(ids.slice(DIRECTORY_PAGE_SIZE + 1))
    expect(first.members[0]).toMatchObject({ id: ids[1], choirs: [] })
    expect(first.members.map((member) => member.id)).not.toContain(viewer)
    expect((await listMemberDirectory(db, { viewerId: viewer, query: `Directory ${token} 00` })).total).toBe(0)
    expect(first.members[0]).not.toHaveProperty("email")
    expect(first.members[0]).not.toHaveProperty("role")
    expect(first.members.map((member) => member.id)).not.toContain(inactive)
    const literal = await member("Username owner", { username: `unique_${token}` })
    expect(
      (await listMemberDirectory(db, { viewerId: viewer, query: `unique_${token}` })).members.map((member) => member.id)
    ).toEqual([literal])
    expect((await listMemberDirectory(db, { viewerId: viewer, query: "%" })).total).toBe(0)
    expect(
      (await listMemberDirectory(db, { viewerId: viewer, query: token, page: Number.POSITIVE_INFINITY })).page
    ).toBe(1)
    expect((await listMemberDirectory(db, { viewerId: viewer, query: token, page: 999 })).page).toBe(2)
  })

  test("Direct Conversation lookup reuses only the requested pair and never creates history", async () => {
    const first = await member()
    const second = await member()
    const outsider = await member()
    const [created] = await db.insert(conversation).values({ kind: "direct" }).returning({ id: conversation.id })
    const [firstMemberId, secondMemberId] = [first, second].sort()
    await db.insert(directConversation).values({ conversationId: created.id, firstMemberId, secondMemberId })
    expect(await findDirectConversation(db, { userId: first, otherUserId: second })).toBe(created.id)
    expect(await findDirectConversation(db, { userId: second, otherUserId: first })).toBe(created.id)
    expect(await findDirectConversation(db, { userId: outsider, otherUserId: second })).toBeNull()
    expect(await findDirectConversation(db, { userId: first, otherUserId: first })).toBeNull()
    expect(await db.select({ count: count() }).from(conversation)).toEqual([{ count: 1 }])
  })
})
