import type { IsoDate } from "../dates"
import type { VOICES } from "../../shared/enum-values"

import type { GroupType, PositionCode } from "./index"

type Voice = (typeof VOICES)[number]
type VoiceDivision = Exclude<Voice, "S" | "A" | "T" | "B">

export type EffectivePosition = {
  id: string
  positionCode: PositionCode | null
  name: string
  contextGroupId: string
  contextName: string | null
  contextType: GroupType
  contextChoirId: string | null
  contextChoirName: string | null
  organisationYear: number | null
  startDate: IsoDate
  endDate: IsoDate | null
  grantedGroups: {
    id: string
    name: string | null
    type: GroupType
    choirId: string | null
    organisationYear: number | null
  }[]
  affiliationGroups: {
    id: string
    name: string | null
    choirName: string | null
    type: GroupType
    choirId: string | null
  }[]
}

export type EffectiveGroup = {
  groupId: string
  name: string | null
  type: GroupType
  choirId: string | null
  choirName: string | null
  active: boolean
  organisationYear: number | null
  startDate: IsoDate
  endDate: IsoDate | null
  voice: VoiceDivision | null
  sectionVoice: Voice | null
  membershipPeriods: {
    id: string
    source: "direct" | "appointment"
    startDate: IsoDate
    endDate: IsoDate | null
    voice: VoiceDivision | null
  }[]
  positions: EffectivePosition[]
}
