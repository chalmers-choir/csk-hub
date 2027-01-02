import type { DirectoryMember, MemberProfile, MemberProfileView } from "@csk-hub/api-client"
import { Link } from "@tanstack/react-router"
import { MessageCircle, Settings, Sparkles } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useOnlineMembers, WithOnlineIndicator } from "@/core/realtime/OnlineIndicator"
import { NotificationAttentionDot, usePushAttention } from "@/features/account/settings/notifications"
import { StartConversationDialog } from "@/features/messaging"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { buttonVariants } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/shared/ui/base/dialog"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { AssociationStatusBadge } from "../association-status"

const nameClass = "font-heading text-2xl font-semibold wrap-break-word sm:text-3xl"
const detailsClass = "mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground"
const iconButton = buttonVariants({ variant: "outline", size: "icon" })

/** Who they are, with the actions on them at the far right. */
export function Identity({ data }: { data: MemberProfileView }) {
  const { profile, permissions, messageConversationId } = data
  const t = useTranslations("MemberProfiles")
  const notificationsCopy = useTranslations("PushNotifications")
  const setupNeeded = usePushAttention(profile.isOwn)
  const isOnline = useOnlineMembers(profile.isOwn ? [] : [profile.id])
  const messageIcon = (
    <>
      <MessageCircle aria-hidden="true" />
      <span className="sr-only">{t("message")}</span>
    </>
  )
  return (
    <header className="flex items-center gap-4">
      <WithOnlineIndicator online={isOnline(profile.id)}>
        <ProfilePicture key={`${profile.id}:${profile.image ?? ""}`} profile={profile} />
      </WithOnlineIndicator>
      <div className="min-w-0 flex-1">
        <h1 className={nameClass}>{profile.name}</h1>
        <div className={detailsClass}>
          {profile.username ? <span>{t("username", { username: profile.username })}</span> : null}
          <GigBadge groups={profile.groups} />
          {profile.associationStatus === "active" ? null : (
            <AssociationStatusBadge status={profile.associationStatus} />
          )}
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        {profile.isOwn ? (
          <Link
            to="/me/settings"
            className={`${iconButton} relative`}
            title={setupNeeded ? notificationsCopy("setupAttention") : t("settings")}
            aria-description={setupNeeded ? notificationsCopy("setupAttention") : undefined}
          >
            <Settings aria-hidden="true" />
            {setupNeeded ? <NotificationAttentionDot /> : null}
            <span className="sr-only">{t("settings")}</span>
          </Link>
        ) : null}
        {permissions.canMessage && messageConversationId ? (
          <Link
            to="/messages/$conversationId"
            params={{ conversationId: messageConversationId }}
            className={buttonVariants({ size: "icon" })}
            title={t("message")}
          >
            {messageIcon}
          </Link>
        ) : permissions.canMessage ? (
          <StartConversationDialog
            initialMember={{
              id: profile.id,
              name: profile.name,
              username: profile.username,
              image: profile.image,
              associationStatus: profile.associationStatus
            }}
            size="icon"
          >
            {messageIcon}
          </StartConversationDialog>
        ) : null}
      </div>
    </header>
  )
}

type KnownIdentity = Pick<DirectoryMember, "name" | "image"> &
  Partial<Pick<DirectoryMember, "username" | "associationStatus">>

/** Shows the name and picture already available without inventing missing membership details. */
export function IdentitySkeleton({ known, ownProfile = false }: { known?: KnownIdentity; ownProfile?: boolean }) {
  const t = useTranslations("MemberProfiles")
  if (!known)
    return (
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-4 w-1/3" />
        </div>
      </div>
    )
  return (
    <header className="flex items-center gap-4">
      <MemberAvatar name={known.name} image={known.image} />
      <div className="min-w-0 flex-1">
        <h1 className={nameClass}>{known.name}</h1>
        <div className={detailsClass}>
          {known.username ? <span>{t("username", { username: known.username })}</span> : null}
          {known.associationStatus && known.associationStatus !== "active" ? (
            <AssociationStatusBadge status={known.associationStatus} />
          ) : null}
          {ownProfile && known.associationStatus === undefined ? <Skeleton className="h-4 w-24" /> : null}
        </div>
      </div>
      {ownProfile ? <Skeleton className="size-9 shrink-0 rounded-4xl" /> : null}
    </header>
  )
}

function ProfilePicture({ profile }: { profile: MemberProfile }) {
  const t = useTranslations("MemberProfiles")
  const [loaded, setLoaded] = useState(false)
  const avatar = <MemberAvatar name={profile.name} image={profile.image} onAvailabilityChange={setLoaded} />
  if (!profile.image) return avatar
  return (
    <Dialog>
      <DialogTrigger
        disabled={!loaded}
        aria-label={t("viewPicture")}
        className="shrink-0 rounded-full enabled:cursor-zoom-in focus-visible:ring-2 focus-visible:ring-primary"
      >
        {avatar}
      </DialogTrigger>
      <DialogContent className="w-[min(88vw,75dvh,512px)] rounded-full bg-transparent p-0 shadow-none ring-0 sm:max-w-none dark:ring-0">
        <DialogTitle className="sr-only">{profile.name}</DialogTitle>
        <MemberAvatar
          name={profile.name}
          image={profile.image}
          zoom
          className="aspect-square size-full [&_[data-slot=avatar-fallback]]:text-6xl"
        />
      </DialogContent>
    </Dialog>
  )
}

/** Gig groups as one badge: people are usually in one, and the rest collapse into "+N". */
function GigBadge({ groups }: Pick<MemberProfile, "groups">) {
  const t = useTranslations("MemberProfiles")
  const groupLabel = useGroupLabel()
  const gigs = groups.filter((group) => group.label.type === "gig-group")
  const [first, ...rest] = gigs
  if (!first) return null
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-dashed px-2.5 py-0.5 text-xs text-foreground"
      title={gigs.map((gig) => groupLabel(gig.label)).join(", ")}
    >
      <Sparkles className="size-3 text-primary" aria-hidden="true" />
      {groupLabel(first.label)}
      {rest.length ? (
        <span className="font-medium text-muted-foreground">{t("moreGigGroups", { count: rest.length })}</span>
      ) : null}
    </span>
  )
}
