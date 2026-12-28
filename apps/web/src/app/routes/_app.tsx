import { createFileRoute, Outlet } from "@tanstack/react-router"
import { affectedReads } from "@/app/realtime-reads"
import { SavedLocale } from "@/app/SavedLocale"
import { useWarmNavigation } from "@/app/use-warm-navigation"
import { sessionScope, useSession } from "@/core/auth/session"
import { AppNavigation, AppQuickAccessBar } from "@/core/navigation/app-navigation"
import { PageScroller } from "@/core/navigation/PageScroller"
import { QuickAccessSpacer } from "@/core/navigation/QuickAccessBar"
import { loginRedirect } from "@/core/navigation/navigation-utils"
import type { UnreadSources } from "@/core/navigation/unread-sources"
import { ActivitySubscription } from "@/core/realtime/ActivitySubscription"
import { useConversationUnreadCount } from "@/features/messaging/queries"
import { usePostUnreadCount } from "@/features/posts/queries"

/** The signed-in shell. A signed-out caller goes to sign-in, then back to the page. */
export const Route = createFileRoute("/_app")({
  beforeLoad: ({ context, location }) => {
    if (!context.session) throw loginRedirect(location.href)
    return { session: context.session }
  },
  component: AppLayout
})

/** Navigation with unread badges, live updates, then the page. */
function AppLayout() {
  const session = useSession()
  if (!session) return null
  return <SignedInLayout key={sessionScope(session)} />
}

function SignedInLayout() {
  useWarmNavigation()
  const unreadSources = useUnreadSources()
  return (
    <>
      <SavedLocale />
      <ActivitySubscription affectedReads={affectedReads} />
      <AppNavigation unreadSources={unreadSources} />
      <PageScroller>
        <Outlet />
        <QuickAccessSpacer />
      </PageScroller>
      <AppQuickAccessBar unreadSources={unreadSources} />
    </>
  )
}

/** The unread counts beside the navigation links, from the features' cached unread reads. */
function useUnreadSources(): UnreadSources {
  return { messages: useConversationUnreadCount(), news: usePostUnreadCount() }
}
