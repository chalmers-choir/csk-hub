import type { GroupLabel, MemberProfile, MemberProfileView } from "@csk-hub/api-client"
import { COMMITTEE_TYPES, cskToday } from "@csk-hub/shared/core/org-structure"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  ArrowRight,
  Crown,
  type LucideIcon,
  MessageCircle,
  Mic2,
  Music2,
  PencilLine,
  Settings,
  Sparkles,
  Users
} from "lucide-react"
import { Suspense, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { StartConversationDialog } from "@/features/messaging"
import { useDuration, useMonthYear } from "@/features/org-structure"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { memberHistoryQuery } from "@/features/org-structure/queries"
import { buttonVariants } from "@/shared/ui/base/button"
import { Dialog, DialogTrigger, DialogTitle, DialogContent } from "@/shared/ui/base/dialog"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { MemberAvatar } from "@/shared/ui/member-avatar"
import { cn } from "@/shared/utils"
import { usePositionLabel } from "./group-label"
import { memberProfileQuery } from "./queries"

/** A member's profile; `/me` shows the caller's own through the same read. */
export function MemberProfileScreen({ memberId }: { memberId: string }) {
  const { data } = useSuspenseQuery(memberProfileQuery(memberId))
  const { profile } = data
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6">
      <Identity data={data} />
      <PositionBanner positions={profile.positions} />
      <CommitteeBanners groups={profile.groups} />
      <Suspense fallback={<Skeleton className="h-20 rounded-3xl" />}>
        <Tenure memberId={profile.id} />
      </Suspense>
      <VoiceRange profile={profile} />
      <OtherGroups groups={profile.groups} />
    </main>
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
          className="aspect-square size-full [&_[data-slot=avatar-fallback]]:text-6xl"
        />
      </DialogContent>
    </Dialog>
  )
}

const iconButton = buttonVariants({ variant: "outline", size: "icon" })

/** Who they are, with the actions on them at the far right. */
function Identity({ data }: { data: MemberProfileView }) {
  const { profile, permissions, messageConversationId } = data
  const t = useTranslations("MemberProfiles")
  const messageIcon = (
    <>
      <MessageCircle aria-hidden="true" />
      <span className="sr-only">{t("message")}</span>
    </>
  )
  return (
    <header className="flex items-center gap-4">
      <ProfilePicture key={profile.image} profile={profile} />
      <div className="min-w-0 flex-1">
        <h1 className="font-heading text-2xl font-semibold wrap-break-word sm:text-3xl">{profile.name}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {profile.username ? <span>{t("username", { username: profile.username })}</span> : null}
          {profile.email ? (
            <span className="truncate">
              <span className="sr-only">{t("email")}</span>
              {profile.email}
            </span>
          ) : null}
          <GigBadge groups={profile.groups} />
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        {permissions.canEdit ? (
          <Link to="/me/edit" className={iconButton} title={t("editProfile")}>
            <PencilLine aria-hidden="true" />
            <span className="sr-only">{t("editProfile")}</span>
          </Link>
        ) : null}
        {profile.isOwn ? (
          <Link to="/me/settings" className={iconButton} title={t("settings")}>
            <Settings aria-hidden="true" />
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
          <StartConversationDialog initialMember={{ id: profile.id, name: profile.name }} size="icon">
            {messageIcon}
          </StartConversationDialog>
        ) : null}
      </div>
    </header>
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

/** How far a Position reaches, which decides how loudly it is shown. */
type Reach = "csk" | "choir" | "section" | "gig"

const REACH: Record<Reach, { icon: LucideIcon; tile: string; chip: string }> = {
  csk: {
    icon: Crown,
    tile: "bg-linear-to-br from-primary to-primary/75 text-primary-foreground",
    chip: "bg-primary text-primary-foreground"
  },
  choir: {
    icon: Music2,
    tile: "bg-primary/12 text-foreground ring-1 ring-primary/25",
    chip: "bg-primary/15 text-primary"
  },
  section: { icon: Mic2, tile: "bg-muted text-foreground ring-1 ring-border", chip: "bg-muted text-foreground" },
  gig: {
    icon: Sparkles,
    tile: "bg-card text-foreground ring-1 ring-border",
    chip: "border border-dashed text-foreground"
  }
}

function reachOf(label: GroupLabel): Reach {
  if (label.type === "section") return "section"
  if (label.type === "choir") return "choir"
  if (label.type === "gig-group") return "gig"
  return "csk"
}

/** The member's widest-reaching Position as a banner, any others as chips below it. */
function PositionBanner({ positions }: Pick<MemberProfile, "positions">) {
  const t = useTranslations("MemberProfiles")
  const positionLabel = usePositionLabel()
  const groupLabel = useGroupLabel()
  const order: Reach[] = ["csk", "choir", "section", "gig"]
  const [first, ...rest] = positions.toSorted(
    (a, b) => order.indexOf(reachOf(a.context.label)) - order.indexOf(reachOf(b.context.label))
  )
  if (!first) return null
  const reach = reachOf(first.context.label)
  const Icon = REACH[reach].icon
  return (
    <section aria-label={t("positions")} className="flex flex-col gap-2">
      <div className={cn("flex items-center gap-4 rounded-4xl px-6 py-5", REACH[reach].tile)}>
        <Icon className="size-8 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium tracking-widest uppercase opacity-75">{t(`reach.${reach}`)}</span>
          <span className="block font-heading text-2xl font-semibold">{positionLabel(first)}</span>
        </span>
        <span className="hidden text-sm opacity-80 sm:block">{groupLabel(first.context.label)}</span>
      </div>
      {rest.length ? (
        <ul className="flex flex-wrap gap-2">
          {rest.map((position) => {
            const { icon: ChipIcon, chip } = REACH[reachOf(position.context.label)]
            return (
              <li key={position.id} className={cn("flex items-center gap-2 rounded-full px-4 py-2 text-sm", chip)}>
                <ChipIcon className="size-4" aria-hidden="true" />
                <span className="font-medium">{positionLabel(position)}</span>
                <span className="opacity-70">{groupLabel(position.context.label)}</span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}

/** When they joined CSK and for how long, as the way into their history. */
function Tenure({ memberId }: { memberId: string }) {
  const { data: history } = useSuspenseQuery(memberHistoryQuery(memberId))
  const t = useTranslations("MemberProfiles")
  const duration = useDuration()
  const monthYear = useMonthYear()
  const today = cskToday()
  const starts = history.placements.map(({ startDate }) => startDate).sort()
  const ends = history.placements.map(({ endDate }) => endDate ?? today).sort()
  const first = starts[0]
  const singing = history.placements.some(({ endDate }) => endDate === null || endDate > today)
  return (
    <Link
      to="/members/$memberId/history"
      params={{ memberId }}
      className="group flex items-center gap-5 rounded-3xl border bg-card px-6 py-4 transition-colors hover:border-primary focus-visible:border-primary focus-visible:outline-none"
    >
      <span className="flex-1">
        <span className="block text-xs text-muted-foreground">{t("inCskSince")}</span>
        <span className="block font-heading text-lg font-semibold">
          {first
            ? t("tenure", {
                date: monthYear(first),
                duration: duration(first, singing ? today : (ends.at(-1) ?? today))
              })
            : t("notRecorded")}
        </span>
      </span>
      <span className="flex items-center gap-1 text-sm font-medium text-primary">
        {t("viewHistory")}
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </Link>
  )
}

const DIVISIONS: MemberProfile["capabilities"] = ["S1", "S2", "A1", "A2", "T1", "T2", "B1", "B2"]

/** The Voices they can sing, high to low, with the Choir tagged under each Voice they sing there now. */
function VoiceRange({ profile }: { profile: MemberProfile }) {
  const t = useTranslations("MemberProfiles")
  const capable = new Set(profile.capabilities)
  const singing = new Map(
    profile.choirs.flatMap((choir) => (choir.section?.voice ? [[choir.section.voice, choir.label.name ?? ""]] : []))
  )
  return (
    <section aria-labelledby="range-title">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id="range-title" className="font-heading text-lg font-semibold">
          {t("range")}
        </h2>
        <span className="text-xs text-muted-foreground">{t("selfReported")}</span>
      </div>
      <ul className="flex items-stretch gap-1">
        {DIVISIONS.map((division) => {
          const can = capable.has(division)
          const choir = singing.get(division)
          return (
            <li key={division} className="flex flex-1 flex-col items-center gap-1.5">
              <span
                className={cn(
                  "h-3 w-full",
                  can ? "bg-primary" : "bg-muted",
                  division === "S1" && "rounded-l-full",
                  division === "B2" && "rounded-r-full"
                )}
              />
              <span className={cn("text-xs font-semibold", can ? "text-foreground" : "text-muted-foreground/50")}>
                {division}
                <span className="sr-only">{can ? t("canSingVoice") : t("cannotSingVoice")}</span>
              </span>
              {choir !== undefined ? (
                <span className="rounded-full bg-foreground px-1.5 text-[0.6rem] text-background">
                  <span className="sr-only">{t("singsIn")}</span>
                  {choir}
                </span>
              ) : null}
            </li>
          )
        })}
      </ul>
      <div className="mt-1 flex justify-between text-[0.65rem] text-muted-foreground" aria-hidden="true">
        <span>{t("rangeHigh")}</span>
        <span>{t("rangeLow")}</span>
      </div>
    </section>
  )
}

function isCommittee(label: GroupLabel) {
  return (COMMITTEE_TYPES as readonly string[]).includes(label.type)
}

/** Committees the member sits on without a Position, as smaller banners under the Position banner. */
function CommitteeBanners({ groups }: Pick<MemberProfile, "groups">) {
  const t = useTranslations("MemberProfiles")
  const groupLabel = useGroupLabel()
  const committees = groups.filter((group) => group.positions.length === 0 && isCommittee(group.label))
  if (committees.length === 0) return null
  return (
    <ul aria-label={t("committees")} className="grid gap-2 sm:grid-cols-2">
      {committees.map((committee) => (
        <li
          key={committee.groupId}
          className="flex items-center gap-3 rounded-3xl bg-primary/8 px-5 py-3 ring-1 ring-primary/20"
        >
          <Users className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-xs font-medium tracking-widest text-muted-foreground uppercase">
              {t("committee")}
            </span>
            <span className="block font-heading font-semibold">{groupLabel(committee.label)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Groups that are neither committees nor gig groups, and held without a Position; the rest show above. */
function OtherGroups({ groups }: Pick<MemberProfile, "groups">) {
  const t = useTranslations("MemberProfiles")
  const groupLabel = useGroupLabel()
  const others = groups.filter(
    (group) => group.positions.length === 0 && group.label.type !== "gig-group" && !isCommittee(group.label)
  )
  if (others.length === 0) return null
  return (
    <section aria-labelledby="groups-title">
      <h2 id="groups-title" className="mb-3 font-heading text-lg font-semibold">
        {t("groups")}
      </h2>
      <ul className="flex flex-wrap gap-2">
        {others.map((group) => (
          <li key={group.groupId} className="rounded-full border px-3 py-1 text-sm">
            {groupLabel(group.label)}
          </li>
        ))}
      </ul>
    </section>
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
      <Skeleton className="h-24 rounded-4xl" />
      <Skeleton className="h-20 rounded-3xl" />
      <Skeleton className="h-16 rounded-3xl" />
    </main>
  )
}
