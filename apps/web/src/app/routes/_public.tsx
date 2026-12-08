import { createFileRoute, Outlet, useMatchRoute } from "@tanstack/react-router"
import { SavedLocale } from "@/app/SavedLocale"
import { sessionScope, useSession } from "@/core/auth/session"
import { useSaveLocalePreference } from "@/core/i18n/locale-preference"
import { LocaleSwitcher } from "@/core/i18n/locale-switcher"
import { ThemeSwitch } from "@/core/theme/ThemeSwitch"
import { CenteredPage } from "@/shared/layouts/centered-page"

/** Sign-in, recovery and information pages, open to everyone. */
export const Route = createFileRoute("/_public")({ component: PublicLayout })

/** A signed-in member's locale choice is saved for them. */
function PublicLayout() {
  const session = useSession()
  const preference = useSaveLocalePreference()
  const matchRoute = useMatchRoute()
  const wide = Boolean(matchRoute({ to: "/privacy" }) || matchRoute({ to: "/support" }))
  return (
    <CenteredPage wide={wide}>
      {session && <SavedLocale key={sessionScope(session)} />}
      <div className="flex w-full items-center gap-4 justify-between">
        <ThemeSwitch />
        <LocaleSwitcher persistLocale={session ? preference.persist : undefined} />
      </div>
      <Outlet />
    </CenteredPage>
  )
}
