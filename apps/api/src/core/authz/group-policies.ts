import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, isInOrganisationYear } from "@csk-hub/shared/core/org-structure"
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
  [GroupType.MemorisationCommittee]: "members",
  [GroupType.ParentsMeeting]: "members",
  [GroupType.Other]: "members"
}

/** Whether something new may name the Group: until it is archived, and an annual Group only during its year. */
export function isCurrentGroup(group: GroupAttributes, today = stockholmToday()): boolean {
  return group.active && isInOrganisationYear(group.organisationYear, today)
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
  const isOver = group.organisationYear !== null && group.organisationYear < currentYear
  if (!isOver) return group

  return groups.find(({ type, organisationYear }) => type === group.type && organisationYear === currentYear)
}

/** Choirs and Föräldramötet cannot publish Posts, even through an Admin. */
function canPublishPostAsGroup(actor: AuthorizationActor, context: PermissionContext["group.publishPost"]): boolean {
  if (context.group?.type === GroupType.Choir || context.group?.type === GroupType.ParentsMeeting) return false
  return canRepresentGroup(actor, context.group, context)
}
