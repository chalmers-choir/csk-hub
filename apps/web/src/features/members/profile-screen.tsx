import type { MemberProfile, MemberProfileView } from "@csk-hub/api-client"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowLeft, Award, Check, History, MessageCircle, Music2, PencilLine, Settings, Users } from "lucide-react"
import { type ReactNode, Suspense, useState } from "react"
import { useCapabilities } from "@/core/api-client/capabilities"
import { useTranslations } from "@/core/i18n/translations"
import { StartConversationDialog } from "@/features/messaging"
import { MemberHistoryPanel, MemberHistorySkeleton } from "@/features/org-structure"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { Badge } from "@/shared/ui/base/badge"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { MemberAvatar } from "@/shared/ui/member-avatar"
import { ChoirCard, MemberGroupsCard } from "./AffiliationCards"
import { usePositionLabel } from "./group-label"
import { memberProfileQuery } from "./queries"

/** A member's profile; `/me` shows the caller's own through the same read. */
export function MemberProfileScreen({ memberId }: { memberId: string }) {
  const { data } = useSuspenseQuery(memberProfileQuery(memberId))
  const t = useTranslations("MemberProfiles")
  const { profile } = data
  const canEditHistory = useCapabilities()?.permissions.manageOrganisation ?? false
  // Kept per member, so that moving to another profile leaves history editing.
  const [editingHistoryOf, setEditingHistoryOf] = useState<string | null>(null)
  const editingHistory = canEditHistory && editingHistoryOf === memberId
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-8 sm:px-6">
      <Link to="/members" className="flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("directoryTitle")}
      </Link>
      <ProfileHeader
        data={data}
        history={
          canEditHistory ? (
            <Button
              type="button"
              variant={editingHistory ? "default" : "outline"}
              onClick={() => setEditingHistoryOf(editingHistory ? null : memberId)}
            >
              {editingHistory ? <Check aria-hidden="true" /> : <History aria-hidden="true" />}
              {editingHistory ? t("doneEditingHistory") : t("editHistory")}
            </Button>
          ) : null
        }
      />
      {editingHistory ? (
        <Suspense fallback={<MemberHistorySkeleton />}>
          <MemberHistoryPanel memberId={memberId} />
        </Suspense>
      ) : (
        <ProfileDetails profile={profile} />
      )}
    </main>
  )
}

function ProfileDetails({ profile }: { profile: MemberProfile }) {
  return (
    <>
      <ProfilePositions positions={profile.positions} />
      <ProfileChoirs choirs={profile.choirs} />
      <ProfileGroups groups={profile.groups} />
      <ProfileVoices capabilities={profile.capabilities} />
    </>
  )
}

function ProfileHeader({ data, history }: { data: MemberProfileView; history: ReactNode }) {
  const { profile } = data
  const t = useTranslations("MemberProfiles")
  return (
    <Card className="relative bg-linear-to-br from-primary/8 via-card to-card">
      <CardContent className="flex flex-col gap-6 sm:flex-row sm:items-center">
        <MemberAvatar name={profile.name} image={profile.image} large />
        <div className="min-w-0 flex-1">
          <p className="mb-2 text-xs font-medium uppercase tracking-widest text-muted-foreground">{t("association")}</p>
          <h1 className="font-heading text-3xl font-semibold wrap-break-word sm:text-4xl">{profile.name}</h1>
          {profile.username ? (
            <p className="mt-2 text-muted-foreground wrap-break-word">
              {t("username", { username: profile.username })}
            </p>
          ) : null}
          {profile.email ? (
            <p className="mt-2 text-sm text-muted-foreground wrap-break-word">
              <span className="sr-only">{t("email")}</span>
              {profile.email}
            </p>
          ) : null}
        </div>
        <ProfileActions data={data} history={history} />
      </CardContent>
    </Card>
  )
}

function ProfileActions({
  data: { profile, permissions, messageConversationId },
  history
}: {
  data: MemberProfileView
  /** Admins' way into editing this member's history. */
  history: ReactNode
}) {
  const t = useTranslations("MemberProfiles")
  return (
    <div className="flex flex-wrap gap-2">
      {history}
      {permissions.canEdit ? (
        <Link to="/me/edit" className={buttonVariants()}>
          <PencilLine className="size-4" aria-hidden="true" />
          {t("editProfile")}
        </Link>
      ) : null}
      {profile.isOwn ? (
        <Link to="/me/settings" className={buttonVariants({ variant: "outline" })}>
          <Settings className="size-4" aria-hidden="true" />
          {t("settings")}
        </Link>
      ) : null}
      {permissions.canMessage && messageConversationId ? (
        <Link
          to="/messages/$conversationId"
          params={{ conversationId: messageConversationId }}
          className={buttonVariants()}
        >
          <MessageCircle className="size-4" aria-hidden="true" />
          {t("message")}
        </Link>
      ) : permissions.canMessage ? (
        <StartConversationDialog initialMember={{ id: profile.id, name: profile.name }}>
          <MessageCircle className="size-4" aria-hidden="true" />
          {t("message")}
        </StartConversationDialog>
      ) : null}
    </div>
  )
}

function ProfilePositions({ positions }: { positions: MemberProfile["positions"] }) {
  const t = useTranslations("MemberProfiles")
  const groupLabel = useGroupLabel()
  const positionLabel = usePositionLabel()
  if (positions.length === 0) return null
  return (
    <section aria-labelledby="positions-title">
      <h2 id="positions-title" className="mb-4 flex items-center gap-2 font-heading text-xl font-semibold">
        <Award className="size-5 text-primary" aria-hidden="true" />
        {t("positions")}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {positions.map((position) => (
          <Card key={position.id} size="sm">
            <CardContent>
              <h3 className="font-semibold">{positionLabel(position)}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {position.groups
                  .map(({ label }) =>
                    label.choirName
                      ? t("groupContext", { group: groupLabel(label), choir: label.choirName })
                      : groupLabel(label)
                  )
                  .join(", ")}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  )
}

function ProfileChoirs({ choirs }: { choirs: MemberProfile["choirs"] }) {
  const t = useTranslations("MemberProfiles")
  return (
    <section aria-labelledby="choirs-title">
      <h2 id="choirs-title" className="mb-4 flex items-center gap-2 font-heading text-xl font-semibold">
        <Music2 className="size-5 text-primary" aria-hidden="true" />
        {t("choirs")}
      </h2>
      {choirs.length ? (
        <div className="grid gap-5 sm:grid-cols-2">
          {choirs.map((choir) => (
            <ChoirCard key={choir.groupId} choir={choir} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("noChoirs")}</p>
      )}
    </section>
  )
}

function ProfileGroups({ groups }: Pick<MemberProfile, "groups">) {
  const t = useTranslations("MemberProfiles")
  if (groups.length === 0) return null
  return (
    <section aria-labelledby="groups-title">
      <h2 id="groups-title" className="mb-4 flex items-center gap-2 font-heading text-xl font-semibold">
        <Users className="size-5 text-primary" aria-hidden="true" />
        {t("groups")}
      </h2>
      <MemberGroupsCard groups={groups} />
    </section>
  )
}

function ProfileVoices({ capabilities }: Pick<MemberProfile, "capabilities">) {
  const t = useTranslations("MemberProfiles")
  return (
    <section aria-labelledby="voices-title">
      <h2 id="voices-title" className="mb-4 font-heading text-xl font-semibold">
        {t("canSing")}
      </h2>
      <Card size="sm">
        <CardContent>
          <p className="mb-3 text-xs text-muted-foreground">{t("selfReported")}</p>
          {capabilities.length ? (
            <ul className="flex flex-wrap gap-2">
              {capabilities.map((voice) => (
                <li key={voice}>
                  <Badge variant="outline" className="h-8 px-3 text-sm">
                    {voice}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("notRecorded")}</p>
          )}
        </CardContent>
      </Card>
    </section>
  )
}

export function MemberProfileSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-8 sm:px-6" aria-busy="true">
      <Skeleton className="h-4 w-32" />
      <Card>
        <CardContent className="flex items-center gap-6">
          <Skeleton className="size-24 shrink-0 rounded-full" />
          <div className="flex-1 space-y-3">
            <Skeleton className="h-9 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </CardContent>
      </Card>
      <div className="grid gap-5 sm:grid-cols-2">
        <Skeleton className="h-56 rounded-4xl" />
        <Skeleton className="h-56 rounded-4xl" />
      </div>
      <Skeleton className="h-24 rounded-4xl" />
    </main>
  )
}
