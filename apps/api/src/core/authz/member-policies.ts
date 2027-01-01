import type { AuthorizationActor, AuthorizationPolicies, MemberAttributes, PermissionContext } from "./model"

/** Shared-profile privacy has no implicit Admin bypass. */
export const memberPolicies = {
  "member.read": canReadMember,
  "member.readEmail": isOwnProfile,
  "member.editProfile": isOwnProfile
} satisfies Pick<AuthorizationPolicies, `member.${string}` & keyof AuthorizationPolicies>

function canReadMember(_actor: AuthorizationActor, { member }: PermissionContext["member.read"]): boolean {
  return isActiveMember(member)
}

function isOwnProfile(
  actor: AuthorizationActor,
  { member }: PermissionContext["member.readEmail" | "member.editProfile"]
): boolean {
  return isActiveMember(member) && member.id === actor.userId
}

function isActiveMember(member: MemberAttributes | null): member is MemberAttributes {
  return member !== null && member.banned !== true
}
