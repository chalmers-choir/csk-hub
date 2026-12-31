import { GroupType } from "./identifiers"

export {
  annualAppointmentDefaults,
  cskToday,
  currentOrganisationYear,
  isAllowedOrganisationYear,
  periodIncludes,
  periodsCoverPeriod,
  shiftDate
} from "./dates"
export type { EffectiveGroup, EffectivePosition } from "./effective"
export { GroupType, PositionCode } from "./identifiers"
export { ORG_STRUCTURE_VIOLATIONS, type OrgStructureResult, type OrgStructureViolation } from "./result"

/**
 * The group types whose Positions are elected posts, as each Board member is elected to one post:
 * a member holds at most one current Position in such a group. Elsewhere, as in a Choir's
 * responsibility groups, a member may hold several.
 */
const ELECTED_POST_GROUP_TYPES: readonly GroupType[] = [GroupType.Board]

export function holdsElectedPosts(type: GroupType) {
  return ELECTED_POST_GROUP_TYPES.includes(type)
}

export type IsoDate = string

export {
  COMMITTEE_TYPES,
  type CommitteeType,
  GROUP_POLICIES,
  organisationYearPeriod,
  POSITION_DEFINITIONS
} from "./catalogue"
export { EXPLICIT_GROUP_NAME_TYPES, hasExplicitGroupName, sectionName } from "./group-names"
export { formatGroupLabel, type GroupLabelInput, groupTypeKey, positionCodeKey } from "./labels"
