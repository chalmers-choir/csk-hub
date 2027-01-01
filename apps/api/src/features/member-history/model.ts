import type { IsoDate } from "@csk-hub/shared/core/dates"
import type { GroupLabelInput, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import type { Voice, VoiceDivision, VoiceFamily } from "@csk-hub/shared/features/voice/model"

/** One period in a Choir, with the Voices sung during it; each Voice puts the singer in a Section. */
type ChoirPlacement = {
  membershipId: string
  choirId: string
  startDate: IsoDate
  /** Exclusive. */
  endDate: IsoDate | null
  voices: { sectionId: string; voice: VoiceDivision; startDate: IsoDate; endDate: IsoDate | null }[]
}

/** Everything one person has been part of, as members read it and an Admin corrects it. */
export type MemberHistory = {
  person: { id: string; name: string }
  joinedAt: IsoDate
  /** Every membership status in CSK and when. The one without an end is today's. */
  associationPeriods: {
    id: string
    status: AssociationStatus
    startDate: IsoDate
    /** Exclusive. */
    endDate: IsoDate | null
  }[]
  placements: ChoirPlacement[]
  appointments: {
    id: string
    positionCode: PositionCode
    contextGroupId: string
    contextLabel: Required<GroupLabelInput>
    organisationYear: number | null
    startDate: IsoDate
    /** Exclusive. */
    endDate: IsoDate | null
  }[]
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
