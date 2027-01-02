import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { TimeInCsk } from "@/features/member-history"
import { Reveal } from "@/shared/ui/Reveal"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { memberFromDirectory, memberProfileQuery } from "../queries"
import { ChoirSections } from "./ChoirSections"
import { CommitteeBanners, OtherGroups } from "./GroupLists"
import { Identity, IdentitySkeleton } from "./Identity"
import { PositionBanner } from "./PositionBanner"
import { VoiceRange } from "./VoiceRange"

/** A member's profile; `/me` shows the caller's own through the same read. */
export function MemberProfileScreen({
  memberId,
  ownProfileRoute = false
}: {
  memberId: string
  ownProfileRoute?: boolean
}) {
  const { data } = useSuspenseQuery(memberProfileQuery(memberId))
  const { profile } = data
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6">
      {ownProfileRoute ? <Identity data={data} /> : null}
      <Reveal className="flex flex-col gap-6">
        {ownProfileRoute ? null : <Identity data={data} />}
        <ChoirSections choirs={profile.choirs} />
        <PositionBanner positions={profile.positions} />
        <CommitteeBanners groups={profile.groups} />
        <VoiceRange profile={profile} />
        <OtherGroups groups={profile.groups} />
        <TimeInCsk memberId={profile.id} ownProfileRoute={ownProfileRoute} />
      </Reveal>
    </main>
  )
}

/** Shows identity already available, without waiting for member details or history. */
export function MemberProfileSkeleton({
  memberId,
  ownIdentity
}: {
  memberId?: string
  ownIdentity?: { id: string; name: string; image: string | null }
}) {
  const queryClient = useQueryClient()
  const id = ownIdentity?.id ?? memberId
  const known = id
    ? (queryClient.getQueryData(memberProfileQuery(id).queryKey)?.profile ?? memberFromDirectory(queryClient, id))
    : undefined
  const identity = ownIdentity ? { ...known, ...ownIdentity } : known
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6" aria-busy="true">
      <IdentitySkeleton known={identity} ownProfile={Boolean(ownIdentity)} />
      <Skeleton className="h-28 rounded-4xl" />
      <Skeleton className="h-24 rounded-4xl" />
      <div className="flex flex-col gap-3">
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-3 w-full rounded-full" />
        <Skeleton className="h-4 w-full" />
      </div>
      <Skeleton className="h-20 rounded-3xl" />
    </main>
  )
}
