import { useQuery } from "@tanstack/react-query"
import { capabilitiesQuery } from "@/core/api-client/capabilities"
import { useTranslations } from "@/core/i18n/translations"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { ThemeSwitch } from "../theme/ThemeSwitch"
import { AccountMenu } from "./AccountMenu"
import { CollapsingHeader } from "./CollapsingHeader"
import { DESTINATIONS, type DestinationId, MENUS, visibleDestinations } from "./destinations"
import { MobileNavigation } from "./MobileNavigation"
import { NavigationFrame } from "./NavigationFrame"
import { type NavLinkItem, NavLinks } from "./NavLinks"
import { QuickAccessBar } from "./QuickAccessBar"
import { TopNavigation } from "./TopNavigation"
import { UnreadBadge, UnreadIndicator } from "./UnreadBadge"
import type { UnreadSources } from "./unread-sources"

export type NavigationConfig = {
  showAdmin: boolean
  user: { name: string; image?: string | null }
}

export interface AppNavigationTemplateProps {
  config: NavigationConfig | null
  unreadSources?: UnreadSources
}

export function AppNavigationTemplate({ config, unreadSources = {} }: AppNavigationTemplateProps) {
  const t = useTranslations("Navigation")
  const itemsOf = (menu: readonly DestinationId[]): NavLinkItem[] =>
    visibleDestinations(menu, config).map((id) => ({
      id,
      href: DESTINATIONS[id].href,
      label: t(DESTINATIONS[id].label),
      badge: config ? <UnreadBadge count={unreadSources[id]} /> : undefined
    }))

  if (!config) {
    return (
      <NavigationFrame
        end={
          <nav aria-label={t("primary")} className="flex items-center gap-1.5">
            <NavLinks items={itemsOf(MENUS.topBar)} />
            <ThemeSwitch />
          </nav>
        }
      />
    )
  }

  return (
    <CollapsingHeader
      links={<TopNavigation items={itemsOf(MENUS.topBar)} />}
      end={
        <div className="md:hidden">
          <MobileNavigation
            items={itemsOf(MENUS.sheet)}
            indicator={<UnreadIndicator counts={Object.values(unreadSources)} />}
          />
        </div>
      }
      // One menu for every screen size: a second would share its Motion layoutIds and break the morph.
      account={<AccountMenu user={config.user} />}
    />
  )
}

/** The header before it is known who is looking: the shapes of what a signed-in User sees. */
function NavigationPlaceholder() {
  return (
    <NavigationFrame
      aria-busy
      links={<Skeleton className="h-5 w-80 lg:w-120" />}
      account={
        <>
          <span aria-hidden="true" className="absolute inset-0 md:avatar-ring" />
          <Skeleton className="relative size-9 rounded-full" />
        </>
      }
    />
  )
}

export interface AppNavigationProps {
  /** The unread counts the app layout composes from its features, shown beside their links. */
  unreadSources: UnreadSources
}

/**
 * The signed-in shell's header, from the cached capabilities. A signed-out caller never sees it:
 * the router sends them to sign-in first.
 */
export function AppNavigation({ unreadSources }: AppNavigationProps) {
  const { data: capabilities, isError } = useQuery(capabilitiesQuery)
  if (!capabilities) return isError ? <AppNavigationTemplate config={null} /> : <NavigationPlaceholder />
  return (
    <AppNavigationTemplate
      unreadSources={unreadSources}
      config={{
        showAdmin: capabilities.permissions.admin || capabilities.permissions.scheduleRehearsals,
        user: { name: capabilities.user.name, image: capabilities.user.image }
      }}
    />
  )
}

/** The quick-access bar for signed-in members on small screens. Render it outside `PageScroller`. */
export function AppQuickAccessBar({ unreadSources }: AppNavigationProps) {
  return useQuery(capabilitiesQuery).data ? <QuickAccessBar unreadSources={unreadSources} /> : null
}
