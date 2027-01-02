import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowLeft, Check, PencilLine } from "lucide-react"
import { Suspense, useState } from "react"
import { useCapabilities } from "@/core/api-client/capabilities"
import { useTranslations } from "@/core/i18n/translations"
import { memberProfileQuery } from "@/features/members/queries"
import { Button } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { MemberCv } from "./MemberCv"
import { MemberHistoryPanel, MemberHistorySkeleton } from "./MemberHistoryPanel"

/** A member's history as a CV every member may read; Admins correct it in place. */
export function MemberHistoryScreen({
  memberId,
  ownProfileRoute = false
}: {
  memberId: string
  ownProfileRoute?: boolean
}) {
  const { data } = useSuspenseQuery(memberProfileQuery(memberId))
  const { profile } = data
  const t = useTranslations("MemberProfiles")
  const canEdit = useCapabilities()?.permissions.manageOrganisation ?? false
  // Kept per member, so that moving to another member's history leaves editing.
  const [editingOf, setEditingOf] = useState<string | null>(null)
  const editing = canEdit && editingOf === memberId
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6">
      <Link
        {...(ownProfileRoute ? { to: "/me" as const } : { to: "/members/$memberId" as const, params: { memberId } })}
        className="flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("backToProfile")}
      </Link>
      <header className="flex flex-wrap items-center gap-5">
        <MemberAvatar name={profile.name} image={profile.image} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium tracking-widest text-muted-foreground uppercase">{t("history")}</p>
          <h1 className="font-heading text-3xl font-semibold wrap-break-word">{profile.name}</h1>
        </div>
        {canEdit ? (
          <Button
            type="button"
            variant={editing ? "default" : "outline"}
            size="icon"
            aria-label={editing ? t("doneEditingHistory") : t("editHistory")}
            title={editing ? t("doneEditingHistory") : t("editHistory")}
            onClick={() => setEditingOf(editing ? null : memberId)}
          >
            {editing ? <Check aria-hidden="true" /> : <PencilLine aria-hidden="true" />}
          </Button>
        ) : null}
      </header>
      <Suspense fallback={<MemberHistorySkeleton />}>
        {editing ? <MemberHistoryPanel memberId={memberId} /> : <MemberCv memberId={memberId} />}
      </Suspense>
    </main>
  )
}

export function MemberHistoryScreenSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6" aria-busy="true">
      <Skeleton className="h-4 w-32" />
      <div className="flex items-center gap-5">
        <Skeleton className="size-14 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-9 w-1/2" />
        </div>
      </div>
      <MemberHistorySkeleton />
    </main>
  )
}
