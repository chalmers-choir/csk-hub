import { useSuspenseQuery } from "@tanstack/react-query"
import { TimeInCsk } from "@/features/member-history"
import { Reveal } from "@/shared/ui/Reveal"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { memberProfileQuery } from "../queries"
import { ChoirSections } from "./ChoirSections"
import { CommitteeBanners, OtherGroups } from "./GroupLists"
import { Identity } from "./Identity"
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
      <Reveal className="flex flex-col gap-6">
        <Identity data={data} />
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

export function MemberProfileSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6" aria-busy="true">
      <div className="flex items-center gap-4">
        <Skeleton className="size-16 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      </div>
      <Skeleton className="h-32 rounded-4xl" />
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
