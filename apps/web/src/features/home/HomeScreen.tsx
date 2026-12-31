import { useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import {
  ComingUpCard,
  ComingUpCardSkeleton,
  NextEventCard,
  NextEventCardSkeleton,
  PendingAttendanceCard
} from "@/features/events"
import { LatestPostsCard } from "@/features/posts"
import { ContentPage } from "@/shared/layouts/content-page"
import { OverviewCardSkeleton } from "@/shared/layouts/overview-card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { HomeShortcuts } from "./HomeShortcuts"
import { useWhatsNew } from "./WhatsNew"

const WIDE = "md:col-span-2"

export function HomeScreen() {
  const whatsNew = useWhatsNew()

  return (
    <ContentPage>
      <Greeting />
      {whatsNew.banner}
      <div className="grid gap-4 md:grid-cols-2">
        <NextEventCard className={WIDE} />
        <PendingAttendanceCard className={WIDE} />
        <ComingUpCard />
        <LatestPostsCard />
      </div>
      <HomeShortcuts />
      {whatsNew.dialog}
    </ContentPage>
  )
}

function Greeting() {
  const session = useSession()
  const t = useTranslations("HomePage")
  const firstName = session?.user.name.trim().split(/\s+/)[0]

  return (
    <h1 className="font-heading text-2xl font-semibold">
      {firstName ? t("greeting", { name: firstName }) : t("greetingAnonymous")}
    </h1>
  )
}

export function HomeScreenSkeleton() {
  return (
    <ContentPage busy>
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 md:grid-cols-2">
        <NextEventCardSkeleton className={WIDE} />
        <ComingUpCardSkeleton />
        <OverviewCardSkeleton />
      </div>
    </ContentPage>
  )
}
