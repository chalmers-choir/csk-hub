import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import {
  appliesIn,
  COMMITTEE_TYPES,
  currentOrganisationYear,
  GroupType,
  type OrgStructureResult,
  organisationYearPeriod,
  POSITION_DEFINITIONS,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision, VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { and, asc, eq, inArray, isNotNull, isNull, lte, ne, notInArray, or } from "drizzle-orm"
import { overlapping } from "@/core/db/periods"
import { user } from "@/core/db/schema/auth"
import {
  choirPlacement,
  directMembership,
  group,
  positionAppointment,
  section,
  voicePeriod
} from "@/core/db/schema/org-structure"
import { appointPosition } from "@/features/org-structure/appointments"
import { recordChoirPlacement } from "@/features/org-structure/choir-placements"
import { addDirectMembership } from "@/features/org-structure/direct-membership"
import { prepareOrganisationYear } from "@/features/org-structure/group-management"
import { voicePeriods } from "@/features/org-structure/recorded-memberships"
import { DEMO_ACCOUNTS } from "./accounts"
import { DIRIGENTS, FORMER_MEMBERS, PASSIVE_MEMBERS, POSITION_HOLDERS, SEED_USERS, type SeedDatabase } from "./data"

const EARLIER_YEARS = 2
const HELPERS = 3
const RECRUITMENT_VOICES = ["S", "A", "T", "B"] as const
const SINGERS_PER_GIG_VOICE = 2
const GIG_VOICES = ["S1", "S2", "A1", "A2", "T1", "T2", "B1", "B2"] as const

const ANNUAL_POSITIONS = [
  [GroupType.Board, PositionCode.Chair],
  [GroupType.Board, PositionCode.ViceChair],
  [GroupType.Board, PositionCode.Treasurer],
  [GroupType.Board, PositionCode.Secretary],
  [GroupType.Board, PositionCode.PublicRelationsOfficer],
  [GroupType.Board, PositionCode.FirstConcertMaster],
  [GroupType.Board, PositionCode.OrganisationGigCoordinator],
  [GroupType.Board, PositionCode.SocialCoordinator],
  [GroupType.SocialCommittee, PositionCode.DeputySocialCoordinator],
  [GroupType.TourCommittee, PositionCode.FinancialOfficer]
] as const
const ANNUAL_CHOIR_POSITIONS = [PositionCode.ChoirConcertMaster, PositionCode.ChoirGigCoordinator]

type Period = { startDate: IsoDate; endDate: IsoDate }
type Singer = Awaited<ReturnType<typeof choirSingers>>[number]

/** They need a history before the other singers are placed, or they would be placed as well. */
export async function giveFormerMembersTheirHistory(database: SeedDatabase, today = stockholmToday()) {
  const { startDate: endDate } = organisationYearPeriod(currentOrganisationYear(today))
  for (const [index, voice] of (["S1", "T1"] as const).entries()) {
    const member = FORMER_MEMBERS[index as 0 | 1]
    const [sung] = await database
      .select({ choirId: group.choirId })
      .from(section)
      .innerJoin(group, eq(group.id, section.groupId))
      .where(eq(section.voice, voice))
    if (!sung?.choirId) throw new Error(`No Section sings ${voice}; run \`bun run ops org bootstrap --yes\` first.`)
    must(
      await recordChoirPlacement(database, {
        userId: member.id,
        choirId: sung.choirId,
        startDate: member.joined,
        endDate,
        voices: [{ startDate: member.joined, voice }]
      })
    )
  }
  await database.update(user).set({ banned: true }).where(eq(user.id, FORMER_MEMBERS[0].id))
}

/**
 * Fills what is vacant: a Position or committee that already has someone is left alone, and nobody gets a
 * second committee or Position responsibility in the same year. Gig groups are allocated separately.
 */
export async function seedOrganisation(database: SeedDatabase, today = stockholmToday()) {
  const current = currentOrganisationYear(today)
  let added = 0
  for (let year = current - EARLIER_YEARS; year <= current; year++) {
    must(await prepareOrganisationYear(database, year, today))
    added += await fillYear(database, year, current)
  }
  return { added }
}

async function fillYear(database: SeedDatabase, year: number, current: number) {
  const isCurrent = year === current
  const period = organisationYearPeriod(year)
  const singers = await availableSingers(database, period)
  const annualGroups = await database.select().from(group).where(eq(group.organisationYear, year))
  const annual = (type: GroupType) => annualGroups.find((row) => row.type === type)?.id as string
  const reserved = new Set(isCurrent ? Object.values(POSITION_HOLDERS) : [])
  const isFree = (suits: (singer: Singer) => boolean) => (singer: Singer) =>
    !reserved.has(singer.userId) && suits(singer)
  let added = 0

  const appoint = async (
    positionCode: PositionCode,
    contextGroupId: string,
    suits: (singer: Singer) => boolean = () => true,
    input: { organisationYear?: number; endDate?: IsoDate | null } = {}
  ) => {
    if (!appliesIn(POSITION_DEFINITIONS[positionCode], year)) return
    if (await isHeld(database, positionCode, contextGroupId, period)) return
    const fixed = isCurrent ? POSITION_HOLDERS[positionCode] : undefined
    const singer = take(singers, (one) => one.userId === fixed && suits(one)) ?? take(singers, isFree(suits))
    if (!singer) return
    must(
      await appointPosition(database, {
        userId: singer.userId,
        positionCode,
        contextGroupId,
        startDate: period.startDate,
        ...input
      })
    )
    added++
  }
  const join = async (
    groupId: string,
    suits: (singer: Singer) => boolean = () => true,
    voices: { voice?: VoiceDivision; voiceFamily?: VoiceFamily } = {}
  ) => {
    const singer = take(singers, isFree(suits))
    if (!singer) return
    must(
      await addDirectMembership(database, { userId: singer.userId, groupId, startDate: period.startDate, ...voices })
    )
    added++
    return singer
  }

  // Continuing Positions changed hands at the start of the current year.
  const continuing = { endDate: isCurrent ? null : period.endDate }
  if (year >= current - 1) {
    // Sections first: only their own singers can hold these.
    for (const { id } of await groupsOfType(database, GroupType.Section)) {
      await appoint(
        PositionCode.SectionParent,
        id,
        ({ sectionId, inSectionSince }) => sectionId === id && inSectionSince <= period.startDate,
        continuing
      )
    }
    for (const { id } of await groupsOfType(database, GroupType.Choir)) {
      const sings = ({ choirId }: Singer) => choirId === id
      await appoint(PositionCode.MusicLibrarian, id, sings, continuing)
      for (const code of ANNUAL_CHOIR_POSITIONS) await appoint(code, id, sings, { organisationYear: year })
    }
  }
  for (const [type, code] of ANNUAL_POSITIONS) await appoint(code, annual(type))

  for (const type of COMMITTEE_TYPES) {
    const continues = type === GroupType.MemorisationCommittee
    if (continues && !isCurrent) continue
    const groupId = continues ? (await groupsOfType(database, type))[0]?.id : annual(type)
    if (!groupId || (await hasMembers(database, groupId))) continue
    if (type === GroupType.RecruitmentCommittee) {
      for (const voiceFamily of RECRUITMENT_VOICES)
        await join(groupId, ({ voice }) => voice?.startsWith(voiceFamily) ?? false, { voiceFamily })
    } else for (let helper = 0; helper < HELPERS; helper++) await join(groupId)
  }

  if (isCurrent) added += (await appointDirigents(database, period)) + (await fillGigGroups(database, period))
  return added
}

/** Each leads the Choir they were placed in, where they have no Voice. */
async function appointDirigents(database: SeedDatabase, period: Period) {
  const placements = await database
    .select({ userId: choirPlacement.userId, choirId: choirPlacement.choirId })
    .from(choirPlacement)
    .leftJoin(voicePeriod, eq(voicePeriod.placementId, choirPlacement.id))
    .where(
      and(
        inArray(choirPlacement.userId, DIRIGENTS),
        isNull(voicePeriod.id),
        isNull(choirPlacement.endDate),
        lte(choirPlacement.startDate, period.startDate)
      )
    )
  let added = 0
  for (const { userId, choirId } of placements) {
    if (!userId || (await isHeld(database, PositionCode.Conductor, choirId, period))) continue
    const tenure = { userId, positionCode: PositionCode.Conductor, contextGroupId: choirId }
    must(await appointPosition(database, { ...tenure, startDate: period.startDate }))
    added++
  }
  return added
}

/** Spread available singers across the vacant gig groups before giving any group a second singer in a Voice. */
async function fillGigGroups(database: SeedDatabase, period: Period) {
  const lineups: { groupId: string; members: Singer[] }[] = []
  for (const { id } of await groupsOfType(database, GroupType.GigGroup)) {
    if (!(await hasMembers(database, id))) lineups.push({ groupId: id, members: [] })
  }
  if (!lineups.length) return 0

  const alreadySinging = await database
    .select({ userId: directMembership.userId })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(and(eq(group.type, GroupType.GigGroup), overlapping(directMembership, period)))
  const assigned = new Set(alreadySinging.map(({ userId }) => userId))
  const singers = (await choirSingers(database, period)).filter(({ userId }) => !assigned.has(userId))
  for (let round = 0; round < SINGERS_PER_GIG_VOICE; round++) {
    for (const voice of GIG_VOICES) {
      for (const { members } of [...lineups].sort((a, b) => a.members.length - b.members.length)) {
        const counts = (choirId: string) => members.filter((member) => member.choirId === choirId).length
        const preferred = singers
          .filter((singer) => singer.voice === voice)
          .sort((a, b) => counts(a.choirId) - counts(b.choirId))[0]
        const singer = preferred && take(singers, (candidate) => candidate.userId === preferred.userId)
        if (singer) members.push(singer)
      }
    }
  }

  let added = 0
  for (const { groupId, members } of lineups) {
    for (const { userId, voice } of members) {
      if (!voice) continue
      must(await addDirectMembership(database, { userId, groupId, voice, startDate: period.startDate }))
      added++
    }
    const [leader] = members
    if (!leader) continue
    must(
      await appointPosition(database, {
        userId: leader.userId,
        positionCode: PositionCode.GigLeader,
        contextGroupId: groupId,
        startDate: period.startDate
      })
    )
    added++
  }
  return added
}

/** Example singers with access who never took time off and were in their Choir when the period began. */
async function choirSingers(database: SeedDatabase, { startDate }: Period) {
  const voices = voicePeriods(database)
  return database
    .select({
      userId: user.id,
      choirId: choirPlacement.choirId,
      sectionId: voices.sectionId,
      inSectionSince: voices.startDate,
      voice: voices.voice
    })
    .from(user)
    .innerJoin(choirPlacement, eq(choirPlacement.userId, user.id))
    .innerJoin(voices, and(eq(voices.placementId, choirPlacement.id), isNotNull(voices.sectionId)))
    .where(
      and(
        inArray(
          user.id,
          SEED_USERS.map(({ id }) => id)
        ),
        notInArray(user.id, Object.values(PASSIVE_MEMBERS)),
        or(isNull(user.banned), eq(user.banned, false)),
        isNull(choirPlacement.endDate),
        isNull(voices.endDate),
        lte(choirPlacement.startDate, startDate)
      )
    )
    .orderBy(asc(user.id))
}

/** Committee and Position incumbents do not receive a second such responsibility in the year. */
async function availableSingers(database: SeedDatabase, period: Period) {
  const singers = await choirSingers(database, period)
  const helpers = await database
    .select({ userId: directMembership.userId })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(and(ne(group.type, GroupType.GigGroup), overlapping(directMembership, period)))
  const holders = await database
    .select({ userId: positionAppointment.userId })
    .from(positionAppointment)
    .where(
      and(
        overlapping(positionAppointment, period),
        notInArray(positionAppointment.positionCode, [PositionCode.GigLeader])
      )
    )
  const busy = new Set([...helpers, ...holders].map(({ userId }) => userId))
  return singers.filter(({ userId }) => !busy.has(userId))
}

function take(singers: Singer[], suits: (singer: Singer) => boolean) {
  const index = singers.findIndex(suits)
  return index === -1 ? undefined : singers.splice(index, 1)[0]
}

async function isHeld(database: SeedDatabase, code: PositionCode, contextGroupId: string, period: Period) {
  const [holder] = await database
    .select({ id: positionAppointment.id })
    .from(positionAppointment)
    .where(
      and(
        eq(positionAppointment.positionCode, code),
        eq(positionAppointment.contextGroupId, contextGroupId),
        overlapping(positionAppointment, period)
      )
    )
    .limit(1)
  return holder !== undefined
}

/** The demo accounts don't count: they get their committees on their own. */
async function hasMembers(database: SeedDatabase, groupId: string) {
  const [member] = await database
    .select({ id: directMembership.id })
    .from(directMembership)
    .where(
      and(
        eq(directMembership.groupId, groupId),
        notInArray(
          directMembership.userId,
          DEMO_ACCOUNTS.map(({ id }) => id)
        )
      )
    )
    .limit(1)
  return member !== undefined
}

function groupsOfType(database: SeedDatabase, type: GroupType) {
  return database
    .select({ id: group.id })
    .from(group)
    .where(and(eq(group.type, type), eq(group.active, true)))
    .orderBy(asc(group.name), asc(group.id))
}

function must<T>(result: OrgStructureResult<T> | undefined) {
  if (!result?.success) throw new Error(`The demo organisation could not be filled: ${result?.error}`)
}
