import { describe, expect, test } from "bun:test"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { ACTIVE_ONLY, EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import type { AudienceTarget } from "./audience-target"
import { type AudienceMembership, inAudience, isOpenTo } from "./event-audience"

// The scheme's "Targets and audience" examples, without a database. Groups are named by id.

const SECTIONS: Record<string, { choir: string; voices: VoiceDivision[] }> = {
  MKB1: { choir: "MK", voices: ["B1"] },
  MKB2: { choir: "MK", voices: ["B2"] },
  MKT1: { choir: "MK", voices: ["T1"] },
  KKB: { choir: "KK", voices: ["B1", "B2"] },
  KKS: { choir: "KK", voices: ["S1", "S2"] },
  DKA1: { choir: "DK", voices: ["A1"] }
}

/** A singer placed in a Section, which makes them a member of its Choir over the same dates. */
function singer(
  sectionId: string,
  voice: VoiceDivision,
  startDate = "2024-08-20",
  endDate: string | null = null
): AudienceMembership[] {
  const section = SECTIONS[sectionId]
  if (!section?.voices.includes(voice)) throw new Error(`${sectionId} does not sing ${voice}.`)
  return [
    { groupId: section.choir, groupType: GroupType.Choir, choirId: null, voice: null, startDate, endDate },
    { groupId: sectionId, groupType: GroupType.Section, choirId: section.choir, voice, startDate, endDate }
  ]
}

function member(groupId: string, startDate = "2024-08-20", endDate: string | null = null): AudienceMembership {
  return { groupId, groupType: GroupType.GigGroup, choirId: null, voice: null, startDate, endDate }
}

const choir = (groupId: string): AudienceTarget => ({ groupId, groupType: GroupType.Choir })
const section = (groupId: string): AudienceTarget => ({ groupId, groupType: GroupType.Section })
const gigGroup = (groupId: string): AudienceTarget => ({ groupId, groupType: GroupType.GigGroup })
const capability = (voice: VoiceDivision): AudienceTarget => ({
  groupId: null,
  groupType: null,
  voiceCapability: voice
})

const forEveryStatus = { audienceMembership: EVERY_STATUS, visibility: NOBODY_ELSE }

// 18:00 on 7 October 2026 in Stockholm.
const OCTOBER_7 = new Date("2026-10-07T16:00:00Z")

function isIn(memberships: AudienceMembership[], targets: AudienceTarget[], startsAt = OCTOBER_7) {
  return inAudience(
    { memberships, associationPeriods: [] },
    { ...forEveryStatus, startsAt, audienceAll: false, targets }
  )
}

function audienceOf(targets: AudienceTarget[], users: Record<string, AudienceMembership[]>, startsAt = OCTOBER_7) {
  return Object.entries(users)
    .filter(([, memberships]) => isIn(memberships, targets, startsAt))
    .map(([name]) => name)
}

const SINGERS = {
  kkBass: singer("KKB", "B2"),
  kkSoprano: singer("KKS", "S1"),
  mkBass1: singer("MKB1", "B1"),
  mkBass2: singer("MKB2", "B2"),
  mkTenor: singer("MKT1", "T1"),
  dkAlto: singer("DKA1", "A1"),
  gigger: [...singer("MKT1", "T1"), member("Alumnikväll")],
  noChoir: [member("Alumnikväll")],
  nobody: []
}

describe("inAudience", () => {
  test("everyone in CSK: every User, in a Choir or not", () => {
    const everyone = { ...forEveryStatus, startsAt: OCTOBER_7, audienceAll: true, targets: [] }
    for (const memberships of Object.values(SINGERS)) {
      expect(inAudience({ memberships, associationPeriods: [] }, everyone)).toBe(true)
    }
  })

  test("no Targets: nobody, so a lost Target never opens the Event to everyone", () => {
    expect(audienceOf([], SINGERS)).toEqual([])
  })

  test("a Choir: its members", () => {
    expect(audienceOf([choir("KK")], SINGERS)).toEqual(["kkBass", "kkSoprano"])
  })

  test("a Voice capability: whoever can sing it, whatever their placement", () => {
    const event = { ...forEveryStatus, startsAt: OCTOBER_7, audienceAll: false, targets: [capability("B2")] }
    const soprano = { memberships: SINGERS.kkSoprano, associationPeriods: [] }
    expect(inAudience({ ...soprano, voiceCapabilities: ["B2"] }, event)).toBe(true)
    expect(inAudience({ memberships: [], associationPeriods: [], voiceCapabilities: ["B2"] }, event)).toBe(true)
    expect(inAudience({ ...soprano, voiceCapabilities: ["B1"] }, event)).toBe(false)
    expect(inAudience({ memberships: SINGERS.mkBass2, associationPeriods: [] }, event)).toBe(false)
  })

  test("a Section: its members", () => {
    expect(audienceOf([section("KKB")], SINGERS)).toEqual(["kkBass"])
  })

  test("a gig group: its members, Choir or not", () => {
    expect(audienceOf([gigGroup("Alumnikväll")], SINGERS)).toEqual(["gigger", "noChoir"])
  })

  test("several Targets are OR'ed", () => {
    expect(audienceOf([section("KKB"), choir("DK"), gigGroup("Alumnikväll")], SINGERS)).toEqual([
      "kkBass",
      "dkAlto",
      "gigger",
      "noChoir"
    ])
  })

  test("Positions and roles play no part: someone in no group sees only Events for everyone", () => {
    expect(audienceOf([choir("KK")], { nobody: [] })).toEqual([])
  })

  describe("dated Memberships", () => {
    const leaving = singer("KKB", "B1", "2020-08-20", "2026-10-06")
    const joining = singer("KKB", "B1", "2026-10-08")
    const lastDay = singer("KKB", "B1", "2020-08-20", "2026-10-07")
    const firstDay = singer("KKB", "B1", "2026-10-07")

    test("count only on the Event's date, excluding the end boundary", () => {
      expect(audienceOf([choir("KK")], { leaving, joining, lastDay, firstDay })).toEqual(["firstDay"])
    })

    test("a Voice change counts the Section the singer is in on the day", () => {
      const changed = [
        ...singer("MKT1", "T1", "2022-08-20", "2026-10-01"),
        ...singer("MKB1", "B1", "2026-10-01").filter(({ groupType }) => groupType === "section")
      ]
      expect(isIn(changed, [section("MKB1")])).toBe(true)
      expect(isIn(changed, [section("MKT1")])).toBe(false)
      expect(isIn(changed, [section("MKT1")], new Date("2026-09-30T16:00:00Z"))).toBe(true)
    })

    test("the date that counts is the start date in Stockholm, not in UTC", () => {
      // 00:30 on 8 October in Stockholm is still 7 October in UTC.
      const justAfterMidnight = new Date("2026-10-07T22:30:00Z")
      expect(isIn(lastDay, [choir("KK")], justAfterMidnight)).toBe(false)
      expect(isIn(joining, [choir("KK")], justAfterMidnight)).toBe(true)
    })
  })
  describe("Former members", () => {
    const former = { status: "former", startDate: "2026-10-01", endDate: null } as const
    const active = { status: "active", startDate: "2020-08-20", endDate: "2026-10-01" } as const
    const left = { memberships: [], associationPeriods: [active, former] }
    const everyone = {
      ...forEveryStatus,
      audienceMembership: { ...EVERY_STATUS, former: false },
      startsAt: OCTOBER_7,
      audienceAll: true,
      targets: []
    }

    test("are only in an Event for everyone in CSK that includes them", () => {
      expect(inAudience(left, everyone)).toBe(false)
      expect(inAudience(left, { ...everyone, audienceMembership: EVERY_STATUS })).toBe(true)
    })

    test("keep the Events for everyone that started before they left", () => {
      expect(inAudience(left, { ...everyone, startsAt: new Date("2026-09-30T16:00:00Z") })).toBe(true)
    })

    test("are back from the day they return", () => {
      const returned = { status: "passive", startDate: "2026-10-07", endDate: null } as const
      const associationPeriods = [active, { ...former, endDate: "2026-10-07" }, returned]
      expect(inAudience({ memberships: [], associationPeriods }, everyone)).toBe(true)
    })
  })

  describe("an Event for chosen membership statuses", () => {
    const singer = (status: "active" | "passive" | "former" | null) => ({
      memberships: SINGERS.kkBass,
      associationPeriods: status ? [{ status, startDate: "2020-01-01", endDate: null } as const] : []
    })
    const event = {
      startsAt: OCTOBER_7,
      audienceAll: false,
      targets: [choir("KK")],
      audienceMembership: ACTIVE_ONLY,
      visibility: NOBODY_ELSE
    }

    test.each([{ targets: [choir("KK")] }, { targets: [], audienceAll: true }])(
      "is for and open to those statuses alone, a missing one counting as active: %j",
      (address) => {
        const forActive = { ...event, ...address }
        for (const rule of [inAudience, isOpenTo]) {
          expect([null, "active", "passive", "former"].map((s) => rule(singer(s as null), forActive))).toEqual([
            true,
            true,
            false,
            false
          ])
        }
        const forFormer = { ...forActive, audienceMembership: { active: false, passive: false, former: true } }
        expect(inAudience(singer("former"), forFormer)).toBe(true)
        expect(inAudience(singer(null), forFormer)).toBe(false)
      }
    )

    test("is open to the statuses its visibility adds, without being for them", () => {
      const visibility = { csk: true, choirs: [], active: false, passive: true, former: false }
      const visible = { ...event, visibility }
      expect(isOpenTo(singer("passive"), visible)).toBe(true)
      expect(inAudience(singer("passive"), visible)).toBe(false)
      expect(isOpenTo(singer("former"), visible)).toBe(false)
    })
  })
})

describe("an Event for pateter", () => {
  const boardOf = (organisationYear: number, endDate: string): AudienceMembership => ({
    ...member(`board ${organisationYear}`, `${organisationYear}-07-01`, endDate),
    groupType: GroupType.Board,
    organisationYear
  })
  const users = {
    earlier: [boardOf(2024, "2025-07-01")],
    leftEarly: [boardOf(2024, "2024-09-01")],
    sitting: [boardOf(2026, "2027-07-01")],
    singer: singer("KKB", "B2")
  }
  const allPast = { groupId: null, groupType: null, pastGroupType: GroupType.Board } as const

  test("of one year is for everyone who was in that committee", () => {
    const target = { groupId: "board 2024", groupType: GroupType.Board }
    expect(audienceOf([target], users)).toEqual(["earlier", "leftEarly"])
  })

  test("of every year leaves the sitting committee out unless it is included", () => {
    expect(audienceOf([allPast], users)).toEqual(["earlier", "leftEarly"])
    expect(audienceOf([{ ...allPast, includesSitting: true }], users)).toEqual(["earlier", "leftEarly", "sitting"])
  })

  test("counts a committee as over from the Event's own date", () => {
    expect(audienceOf([allPast], users, new Date("2027-08-01T16:00:00Z"))).toContain("sitting")
  })
})
