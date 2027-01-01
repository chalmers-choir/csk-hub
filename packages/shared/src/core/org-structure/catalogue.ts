import { GroupType, PositionCode } from "./identifiers"

export type GroupPolicy = {
  scope: "csk" | "choir"
  lifetime: "annual" | "continuing" | "fluid"
  /** How someone joins other than through a Position. A Choir and its Sections take only Choir placements. */
  directMembership: "yes" | "helpers" | "placement" | "no"
  cardinality: "singleton" | "multiple" | "existing-choirs" | "four-sections"
}

export const GROUP_POLICIES = {
  [GroupType.Choir]: {
    scope: "csk",
    lifetime: "continuing",
    directMembership: "placement",
    cardinality: "existing-choirs"
  },
  [GroupType.Section]: {
    scope: "choir",
    lifetime: "continuing",
    directMembership: "placement",
    cardinality: "four-sections"
  },
  [GroupType.Board]: { scope: "csk", lifetime: "annual", directMembership: "no", cardinality: "singleton" },
  [GroupType.GigCommittee]: { scope: "csk", lifetime: "annual", directMembership: "helpers", cardinality: "singleton" },
  [GroupType.SocialCommittee]: {
    scope: "csk",
    lifetime: "annual",
    directMembership: "helpers",
    cardinality: "singleton"
  },
  [GroupType.ConcertCommittee]: {
    scope: "csk",
    lifetime: "annual",
    directMembership: "helpers",
    cardinality: "singleton"
  },
  [GroupType.RecruitmentCommittee]: {
    scope: "csk",
    lifetime: "annual",
    directMembership: "helpers",
    cardinality: "singleton"
  },
  [GroupType.TourCommittee]: {
    scope: "csk",
    lifetime: "annual",
    directMembership: "helpers",
    cardinality: "singleton"
  },
  [GroupType.NominationCommittee]: {
    scope: "csk",
    lifetime: "annual",
    directMembership: "yes",
    cardinality: "singleton"
  },
  [GroupType.WebTeam]: { scope: "csk", lifetime: "annual", directMembership: "yes", cardinality: "singleton" },
  [GroupType.Archives]: { scope: "csk", lifetime: "annual", directMembership: "yes", cardinality: "singleton" },
  [GroupType.MemorisationCommittee]: {
    scope: "csk",
    lifetime: "continuing",
    directMembership: "yes",
    cardinality: "singleton"
  },
  [GroupType.ParentsMeeting]: {
    scope: "csk",
    lifetime: "continuing",
    directMembership: "no",
    cardinality: "singleton"
  },
  [GroupType.GigGroup]: { scope: "csk", lifetime: "fluid", directMembership: "yes", cardinality: "multiple" },
  [GroupType.Other]: { scope: "csk", lifetime: "fluid", directMembership: "yes", cardinality: "multiple" }
} as const satisfies Record<GroupType, GroupPolicy>

/** In the order Admins see them. The Board is a set of Positions instead. */
export const COMMITTEE_TYPES = [
  GroupType.SocialCommittee,
  GroupType.GigCommittee,
  GroupType.ConcertCommittee,
  GroupType.RecruitmentCommittee,
  GroupType.TourCommittee,
  GroupType.NominationCommittee,
  GroupType.WebTeam,
  GroupType.Archives,
  GroupType.MemorisationCommittee
] as const

export type CommitteeType = (typeof COMMITTEE_TYPES)[number]

/**
 * The Organisational years a rule applies to, both included. Without a first year it always has, and without a
 * last year it still does.
 */
export type RuleYears = { firstYear?: number; lastYear?: number }

export type PositionDefinition = RuleYears & {
  context: GroupType
  prerequisite: boolean
  /** One Group type may be granted in several ranges of years, if they don't overlap. */
  grants: readonly (RuleYears & { groupType: GroupType })[]
  endPolicy: "annual" | "fluid"
}

/** Stable identities, independent of display labels. Read `grants` through `grantsDuring`, which heeds their years. */
export const POSITION_DEFINITIONS: Record<PositionCode, PositionDefinition> = {
  [PositionCode.Chair]: {
    context: GroupType.Board,
    prerequisite: false,
    grants: [{ groupType: GroupType.Board }],
    endPolicy: "annual"
  },
  [PositionCode.ViceChair]: {
    context: GroupType.Board,
    prerequisite: false,
    grants: [{ groupType: GroupType.Board }, { groupType: GroupType.RecruitmentCommittee }],
    endPolicy: "annual"
  },
  [PositionCode.Treasurer]: {
    context: GroupType.Board,
    prerequisite: false,
    grants: [{ groupType: GroupType.Board }],
    endPolicy: "annual"
  },
  [PositionCode.Secretary]: {
    context: GroupType.Board,
    prerequisite: false,
    grants: [{ groupType: GroupType.Board }, { groupType: GroupType.ParentsMeeting }],
    endPolicy: "annual"
  },
  [PositionCode.PublicRelationsOfficer]: {
    context: GroupType.Board,
    prerequisite: false,
    grants: [{ groupType: GroupType.Board }],
    endPolicy: "annual"
  },
  [PositionCode.FirstConcertMaster]: {
    context: GroupType.Board,
    prerequisite: false,
    grants: [{ groupType: GroupType.Board }, { groupType: GroupType.ConcertCommittee }],
    endPolicy: "annual"
  },
  [PositionCode.OrganisationGigCoordinator]: {
    context: GroupType.Board,
    prerequisite: false,
    grants: [{ groupType: GroupType.Board }, { groupType: GroupType.GigCommittee }],
    endPolicy: "annual"
  },
  [PositionCode.SocialCoordinator]: {
    context: GroupType.Board,
    prerequisite: false,
    grants: [{ groupType: GroupType.Board }, { groupType: GroupType.SocialCommittee }],
    endPolicy: "annual"
  },
  [PositionCode.DeputySocialCoordinator]: {
    context: GroupType.SocialCommittee,
    prerequisite: false,
    grants: [{ groupType: GroupType.SocialCommittee }],
    endPolicy: "annual"
  },
  [PositionCode.FinancialOfficer]: {
    context: GroupType.TourCommittee,
    prerequisite: false,
    grants: [{ groupType: GroupType.TourCommittee }],
    endPolicy: "annual"
  },
  [PositionCode.Conductor]: {
    context: GroupType.Choir,
    prerequisite: true,
    grants: [],
    endPolicy: "fluid"
  },
  [PositionCode.MusicLibrarian]: {
    context: GroupType.Choir,
    prerequisite: true,
    grants: [],
    endPolicy: "fluid"
  },
  [PositionCode.ChoirConcertMaster]: {
    context: GroupType.Choir,
    prerequisite: true,
    grants: [{ groupType: GroupType.ConcertCommittee }],
    endPolicy: "annual"
  },
  [PositionCode.ChoirGigCoordinator]: {
    context: GroupType.Choir,
    prerequisite: true,
    grants: [{ groupType: GroupType.GigCommittee }],
    endPolicy: "annual"
  },
  [PositionCode.SectionParent]: {
    context: GroupType.Section,
    prerequisite: true,
    grants: [{ groupType: GroupType.ParentsMeeting }],
    endPolicy: "fluid"
  },
  [PositionCode.GigLeader]: {
    context: GroupType.GigGroup,
    prerequisite: true,
    grants: [],
    endPolicy: "fluid"
  }
}

/**
 * Exclusive calendar-date bounds; 26/27 is [2026-07-01, 2027-07-01).
 * Callers must supply an already validated integer year in 1000–9998; this formatter
 * performs no validation. Commands validate before constructing storage periods.
 */
export function organisationYearPeriod(year: number) {
  return { startDate: `${year}-07-01`, endDate: `${year + 1}-07-01` }
}
