import type { CommitteeType, GroupLabelInput, GroupType, IsoDate, PositionCode } from "../../core/org-structure"
import type { Voice, VoiceDivision, VoiceFamily } from "../voice/model"
import type { Placement } from "./roster"

/**
 * The organisation as the Admin pages read it. The API builds these, its contract describes them,
 * and the web app consumes the generated response types.
 */

export type SingerPlacement = Placement & {
  membershipId: string
  sectionId: string
  sectionName: string
  startDate: IsoDate
  /** The first day of a planned change away from this placement. */
  endDate: IsoDate | null
}

export type Person = {
  id: string
  name: string
  choirs: { id: string; name: string; since: IsoDate }[]
  placements: SingerPlacement[]
  planned: SingerPlacement[]
  /** Declared or sung in a Section. */
  voices: VoiceDivision[]
}

export type ChoirStructure = { id: string; name: string; sections: { id: string; name: string; voice: Voice }[] }

export type SlotHolder = {
  appointmentId: string
  userId: string
  name: string
  inactive: boolean
  startDate: IsoDate
  endDate: IsoDate | null
}

export type PositionSlot = {
  key: string
  positionCode: PositionCode
  contextType: GroupType
  /** Null for an annual Group that its year has not been set up with yet. */
  contextGroupId: string | null
  choir: { id: string; name: string } | null
  section: { id: string; name: string } | null
  organisationYear: number | null
  holders: SlotHolder[]
}

/** Who would stop being a Helper, and where, by the key of the Position they would take. */
export type HelperNotices = Record<string, { userId: string; type: GroupType }[]>

/** A current or planned appointment that ends with a singer's place in their Choir or Section. */
export type DependentAppointment = {
  userId: string
  positionCode: PositionCode
  contextGroupId: string
  contextType: GroupType
  choirId: string | null
}

export type RosterMember = {
  membershipId: string
  userId: string
  name: string
  voice: VoiceDivision | null
  voiceFamily: VoiceFamily | null
  choirs: { id: string; name: string }[]
  startDate: IsoDate
  endDate: IsoDate | null
}

export type Committee = {
  /** The Group type, or the Group's id for an Other Group. */
  key: string
  type: CommitteeType | typeof GroupType.Other
  groupId: string | null
  name: string | null
  organisationYear: number | null
  members: RosterMember[]
}

/** What a committee is missing in a year: vacant Positions, then its own composition. */
export type CommitteeGaps = { vacant: number; families: string[]; choirs: string[] }

/** A committee as the Committees page lists it, with the Positions that grant it. */
export type CommitteeOverview = Committee & { slots: PositionSlot[]; gaps: CommitteeGaps }

export type GigGroup = {
  id: string
  name: string
  active: boolean
  /** Current and planned members; Inactive Users are left out. */
  members: RosterMember[]
  /** The Gigledare Position, with its current and planned holders. */
  leader: PositionSlot
}

export type GigGroupSummary = {
  id: string
  name: string
  active: boolean
  /** The Voices of those singing in it today. */
  voices: VoiceDivision[]
}

export type HistoryMembership = {
  id: string
  userId: string
  groupId: string
  name: string
  startDate: IsoDate
  /** Exclusive. */
  endDate: IsoDate | null
  voice: VoiceDivision | null
  voiceFamily: VoiceFamily | null
}

export type HistoryTenure = {
  id: string
  userId: string
  name: string
  positionCode: PositionCode
  contextGroupId: string
  organisationYear: number | null
  startDate: IsoDate
  /** Exclusive. */
  endDate: IsoDate | null
}

/** One Group's past, present and planned participation, as the Group history page shows it. */
export type GroupHistory = {
  group: {
    id: string
    label: Required<GroupLabelInput>
    type: GroupType
    active: boolean
    organisationYear: number | null
  }
  /** Set for a Section. */
  sectionVoice: Voice | null
  memberships: HistoryMembership[]
  /** Positions held in this Group. */
  appointments: HistoryTenure[]
  /** Held elsewhere, with Membership here. */
  granted: (HistoryTenure & { contextLabel: Required<GroupLabelInput> })[]
  /** The Groups a record could belong to instead of this one, newest year first. */
  contexts: { id: string; organisationYear: number | null; label: Required<GroupLabelInput> }[]
  /** The Sections of this Section's Choir, archived ones included. */
  placementSections: { id: string; active: boolean; voice: Voice; label: Required<GroupLabelInput> }[]
  /** The years a Choir's annual Positions can be recorded in, newest first. */
  years: number[]
  positionCodes: PositionCode[]
  people: Person[]
}

/** The year a year-by-year page shows, and the years it can step to. */
export type YearContext = {
  today: IsoDate
  years: number[]
  currentYear: number
  year: number
  /** Whether the year's annual Groups exist yet. */
  setUp: boolean
}

/** One period in a Choir, with the Voices sung during it; each Voice puts the singer in a Section. */
export type HistoryChoirPlacement = {
  membershipId: string
  choirId: string
  startDate: IsoDate
  /** Exclusive. */
  endDate: IsoDate | null
  voices: { sectionId: string; voice: VoiceDivision; startDate: IsoDate; endDate: IsoDate | null }[]
}

/** Everything one person has been part of, as an Admin records and corrects it. */
export type MemberHistory = {
  person: { id: string; name: string }
  placements: HistoryChoirPlacement[]
  appointments: (Omit<HistoryTenure, "userId" | "name"> & { contextLabel: Required<GroupLabelInput> })[]
  /** Memberships outside the Choirs and their Sections. */
  memberships: {
    id: string
    groupId: string
    label: Required<GroupLabelInput>
    type: GroupType
    organisationYear: number | null
    voice: VoiceDivision | null
    voiceFamily: VoiceFamily | null
    startDate: IsoDate
    /** Exclusive. */
    endDate: IsoDate | null
  }[]
  /** Every Choir with its Sections, archived ones included. */
  choirs: { id: string; name: string; active: boolean; sections: { id: string; voice: Voice; active: boolean }[] }[]
  /** The Groups without a year that take Members directly, such as gig groups, archived ones included. */
  groups: { id: string; label: Required<GroupLabelInput>; type: GroupType; active: boolean }[]
}
