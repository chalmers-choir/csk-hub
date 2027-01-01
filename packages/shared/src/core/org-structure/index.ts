import { GroupType } from "./identifiers"

export {
  annualAppointmentDefaults,
  type CommitteeEnd,
  currentOrganisationYear,
  isAllowedOrganisationYear,
  isInOrganisationYear,
  isOrganisationYear,
  isPastCommittee,
  isPastOrganisationYear,
  yearLabel
} from "./organisation-year"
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

export {
  BOOK_COMMITTEE_TYPES,
  COMMITTEE_TYPES,
  type CommitteeType,
  GROUP_POLICIES,
  isCommittee,
  isNamedCommittee,
  NAMED_COMMITTEE_TYPES,
  type NamedCommitteeType,
  PAST_GROUP_TYPES,
  type PastGroupType,
  organisationYearPeriod,
  POSITION_DEFINITIONS
} from "./catalogue"
export { appliesIn, duringYears, grantsDuring } from "./rule-years"
export { EXPLICIT_GROUP_NAME_TYPES, groupName, hasExplicitGroupName, sectionName, singerLabel } from "./group-names"
export { formatActingGroupLabel, formatGroupLabel, type GroupLabelInput, groupTypeKey, positionCodeKey } from "./labels"
export { type AudienceKind, audienceKindOfGroup, isOneAudienceKind } from "./audience-kind"
export { isPrivateAudience } from "./private-audience"
