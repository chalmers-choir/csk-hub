import { useSession } from "@/core/auth/session"
import { MemberProfileScreen } from "./profile/MemberProfileScreen"

/** `/members/$memberId`. */
export function MemberProfilePage({ memberId }: { memberId: string }) {
  return <MemberProfileScreen memberId={memberId} />
}

/** `/me`: the signed-in member's own profile, read and cached like anyone else's. */
export function OwnProfilePage() {
  return <MemberProfileScreen memberId={useSession()?.user.id ?? ""} ownProfileRoute />
}
