import type { AssociationStatus } from "../user-management/association"
import type { IsoDate } from "../../core/dates"
import type { CommitteeType, GroupType, NamedCommitteeType, PositionCode } from "../../core/org-structure"
import type { Voice, VoiceDivision, VoiceFamily } from "../voice/model"
import type { Placement } from "./roster"

/**
 * The organisation as the Admin pages read it. The API builds these, its contract describes them,
 * and the web app consumes the generated response types.
 */

export type SingerPlacement = Placement & {
  membershipId: string
  sectionId: string
  /** What this makes them: KKB2. */
  singsAs: string
  startDate: IsoDate
  /** The first day of a planned change away from this placement. */
  endDate: IsoDate | null
}

export type Person = {
  associationStatus: AssociationStatus | null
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
  deactivated: boolean
  startDate: IsoDate
  endDate: IsoDate | null
}

/** What remains of a tenure or Membership once its person is erased. It is always over. */
export type ErasedPeriod = { id: string; startDate: IsoDate; endDate: IsoDate }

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
  /** Earlier holders who have been erased. */
  erased: ErasedPeriod[]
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
  /** The Group type, or the Group's id for a committee without a year. */
  key: string
  type: CommitteeType | NamedCommitteeType
  groupId: string | null
  name: string | null
  organisationYear: number | null
  /** False once a committee without a year is archived. */
  active: boolean
  members: RosterMember[]
  /** In a finished year, the members who have been erased. */
  erased: ErasedPeriod[]
}

/** What a committee is missing in a year: vacant Positions, then its own composition. */
export type CommitteeGaps = { vacant: number; families: string[]; choirs: string[] }

/** A committee as the Committees page lists it, with the Positions that grant it. */
export type CommitteeOverview = Committee & { slots: PositionSlot[]; gaps: CommitteeGaps }

export type GigGroup = {
  id: string
  name: string
  active: boolean
  /** Current and planned members; Deactivated Users are left out. */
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

/** The year a year-by-year page shows, and the years it can step to. */
export type YearContext = {
  today: IsoDate
  years: number[]
  currentYear: number
  year: number
  /** Whether the year's annual Groups exist yet. */
  setUp: boolean
}
