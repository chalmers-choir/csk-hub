import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  isInOrganisationYear,
  isPastCommittee,
  isPastOrganisationYear,
  PAST_GROUP_TYPES
} from "@csk-hub/shared/core/org-structure"
import { holdsCurrentPosition, isCurrentMember } from "./current-positions"
import type {
  AuthorizationActor,
  AuthorizationPolicies,
  GroupAttributes,
  PermissionContext,
  RepresentationFacts
} from "./model"

/** Group authority is not permission to act on arbitrary Post or Event instances. */
export const groupPolicies = {
  "group.publishPost": canPublishPostAsGroup,
  "group.manageEvents": (actor, context) => canRepresentGroup(actor, context.group, context)
} satisfies Pick<AuthorizationPolicies, `group.${string}` & keyof AuthorizationPolicies>

/**
 * Who acts for a Group of each type: anyone in it, only whoever holds a Position in the Group itself, or nobody.
 * An Admin acts for them all.
 */
const REPRESENTATIVES: Record<GroupType, "members" | "position-holders" | "nobody"> = {
  // A Dirigent and a Konsertmästare have permissions of their own for their Choir's Events.
  [GroupType.Choir]: "nobody",
  // The Stämförälder.
  [GroupType.Section]: "position-holders",
  // The Gigledare.
  [GroupType.GigGroup]: "position-holders",

  [GroupType.Board]: "members",
  [GroupType.GigCommittee]: "members",
  [GroupType.SocialCommittee]: "members",
  [GroupType.ConcertCommittee]: "members",
  [GroupType.RecruitmentCommittee]: "members",
  [GroupType.TourCommittee]: "members",
  [GroupType.NominationCommittee]: "members",
  [GroupType.WebTeam]: "members",
  [GroupType.Archives]: "members",
  [GroupType.ParentsMeeting]: "members",
  [GroupType.MemorisationCommittee]: "members",
  [GroupType.GreenBookCommittee]: "members",
  [GroupType.BlackBookCommittee]: "members",
  [GroupType.AnniversaryCommittee]: "members",
  [GroupType.Other]: "members"
}

/** Whether something new may name the Group: until it is archived, and an annual Group only during its year. */
export function isCurrentGroup(group: GroupAttributes, today = stockholmToday()): boolean {
  return group.active && isInOrganisationYear(group.organisationYear, today)
}

/** A committee that is over, whose members are now its pateter: an earlier year's, or an archived one. */
export function isPastGroup(group: GroupAttributes, today = stockholmToday()): boolean {
  return isPastCommittee(group, today)
}

type AddressingFacts = Pick<RepresentationFacts, "groups" | "memberships" | "today">

/** An Admin and the sitting Board may address anyone. */
export function canAddressAnyone(actor: AuthorizationActor, facts: AddressingFacts): boolean {
  const { groups, memberships, today = stockholmToday() } = facts
  const sittingBoard = groups.find((group) => group.type === GroupType.Board && isCurrentGroup(group, today))
  return actor.isAdmin || (sittingBoard !== undefined && isCurrentMember(actor, memberships, sittingBoard.id, today))
}

/** Whoever is or has been in a committee may address every year of it, the sitting one included. */
export function canAddressEveryYearOf(actor: AuthorizationActor, type: GroupType, facts: AddressingFacts): boolean {
  if (!PAST_GROUP_TYPES.some((pastType) => pastType === type)) return false
  if (canAddressAnyone(actor, facts)) return true

  const { groups, today = stockholmToday() } = facts
  const ids = new Set(groups.filter((group) => group.type === type).map(({ id }) => id))
  return facts.memberships.some(
    ({ userId, groupId, startDate }) => userId === actor.userId && ids.has(groupId) && startDate <= today
  )
}

/** Whether the actor may address the pateter of a past Group. An Other Group only counts as itself. */
export function canAddressPateter(actor: AuthorizationActor, group: GroupAttributes, facts: AddressingFacts): boolean {
  if (!isPastGroup(group, facts.today)) return false
  const wasInIt = facts.memberships.some(({ userId, groupId }) => userId === actor.userId && groupId === group.id)
  return wasInIt || canAddressAnyone(actor, facts) || canAddressEveryYearOf(actor, group.type, facts)
}

/**
 * Whether the actor may address the Group, in the name of `sender` or as themselves: a Group they are in, a Section of
 * their Choir, or any whole Choir for those who act for a CSK-wide Group.
 */
export function canAddressGroup(
  actor: AuthorizationActor,
  target: GroupAttributes & { choirId: string | null },
  sender: (GroupAttributes & { choirId: string | null }) | null | undefined,
  facts: RepresentationFacts
): boolean {
  if (canAddressPateter(actor, target, facts)) return true
  if (!isCurrentGroup(target, facts.today)) return false
  if (canAddressAnyone(actor, facts) || canAddressEveryYearOf(actor, target.type, facts)) return true

  const isMemberOf = (groupId: string | null) =>
    groupId !== null && isCurrentMember(actor, facts.memberships, groupId, facts.today)
  if (isMemberOf(target.id)) return true
  if (target.type === GroupType.Section && isMemberOf(target.choirId)) return true

  const isCskWideSender = sender?.choirId === null && sender.type !== GroupType.Choir
  return isCskWideSender && target.type === GroupType.Choir && canManageWorkOf(actor, sender, facts)
}

/** The types whose past committees the actor may address all at once, leaving out those that have none. */
export function addressablePastTypes(actor: AuthorizationActor, facts: AddressingFacts) {
  return PAST_GROUP_TYPES.filter(
    (type) =>
      facts.groups.some((group) => group.type === type && isPastGroup(group, facts.today)) &&
      canAddressEveryYearOf(actor, type, facts)
  )
}

/** Whether the actor speaks for the Group today, as when they publish a Post or organise an Event in its name. */
export function canRepresentGroup(
  actor: AuthorizationActor,
  group: GroupAttributes | null | undefined,
  { memberships, positionAppointments, today = stockholmToday() }: RepresentationFacts
): boolean {
  if (!group || !isCurrentGroup(group, today)) return false
  if (actor.isAdmin) return true

  switch (REPRESENTATIVES[group.type]) {
    case "members":
      return isCurrentMember(actor, memberships, group.id, today)
    case "position-holders":
      return holdsCurrentPosition(actor, positionAppointments, group.id, today)
    case "nobody":
      return false
  }
}

/** Whether the actor looks after what the Group has already published or organised. */
export function canManageWorkOf(
  actor: AuthorizationActor,
  group: GroupAttributes | null | undefined,
  facts: RepresentationFacts
): boolean {
  return canRepresentGroup(actor, group && currentSuccessor(group, facts), facts)
}

/** When an annual Group's year is over, this year's Group of the same type takes over its work. */
function currentSuccessor(group: GroupAttributes, { groups, today = stockholmToday() }: RepresentationFacts) {
  const currentYear = currentOrganisationYear(today)
  if (!isPastOrganisationYear(group.organisationYear, today)) return group

  return groups.find(({ type, organisationYear }) => type === group.type && organisationYear === currentYear)
}

/** Choirs and Föräldramötet cannot publish Posts, even through an Admin. */
function canPublishPostAsGroup(actor: AuthorizationActor, context: PermissionContext["group.publishPost"]): boolean {
  if (context.group?.type === GroupType.Choir || context.group?.type === GroupType.ParentsMeeting) return false
  return canRepresentGroup(actor, context.group, context)
}
