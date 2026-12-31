import type { ReactNode } from "react"
import { affectedReads } from "@/app/realtime-reads"
import { SavedLocale } from "@/app/SavedLocale"
import { useWarmNavigation } from "@/app/use-warm-navigation"
import { AppNavigation, AppQuickAccessBar } from "@/core/navigation/app-navigation"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { PageScroller } from "@/core/navigation/PageScroller"
import { QuickAccessSpacer } from "@/core/navigation/QuickAccessBar"
import type { UnreadSources } from "@/core/navigation/unread-sources"
import { ActivitySubscription } from "@/core/realtime/ActivitySubscription"
import { useConversationUnreadCount } from "@/features/messaging/queries"
import { usePostUnreadCount } from "@/features/posts/queries"

/** Navigation with unread badges, live updates, then the page. */
export function SignedInShell({ children }: { children: ReactNode }) {
  useWarmNavigation()
  const unreadSources = useUnreadSources()
  return (
    <div data-app-shell="" className="contents">
      <SavedLocale />
      <ActivitySubscription affectedReads={affectedReads} />
      <AppNavigation unreadSources={unreadSources} />
      <PageScroller>
        <PageBreadcrumb />
        {children}
        <QuickAccessSpacer />
      </PageScroller>
      <AppQuickAccessBar unreadSources={unreadSources} />
    </div>
  )
}

/** The unread counts beside the navigation links, from the features' cached unread reads. */
function useUnreadSources(): UnreadSources {
  return { messages: useConversationUnreadCount(), news: usePostUnreadCount() }
}
