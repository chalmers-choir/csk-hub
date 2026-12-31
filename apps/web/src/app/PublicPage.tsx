import { app } from "@csk-hub/shared/core/config/app"
import type { ReactNode } from "react"
import { SavedLocale } from "@/app/SavedLocale"
import { sessionScope, useSession } from "@/core/auth/session"
import { useSaveLocalePreference } from "@/core/i18n/locale-preference"
import { LocaleSwitcher } from "@/core/i18n/locale-switcher"
import { EnvironmentBadge } from "@/core/navigation/EnvironmentBadge"
import { ThemeSwitch } from "@/core/theme/ThemeSwitch"
import { CenteredPage } from "@/shared/layouts/centered-page"

/** A page outside the signed-in shell. A signed-in member's locale choice is saved for them. */
export function PublicPage({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const session = useSession()
  const preference = useSaveLocalePreference()
  return (
    <CenteredPage wide={wide}>
      {session && <SavedLocale key={sessionScope(session)} />}
      <div className="flex w-full items-center gap-4 justify-between">
        <ThemeSwitch />
        {wide ? <EnvironmentBadge /> : null}
        <LocaleSwitcher persistLocale={session ? preference.persist : undefined} />
      </div>
      {!wide ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="font-heading text-2xl font-semibold">{app.name}</span>
          <EnvironmentBadge />
        </div>
      ) : null}
      {children}
    </CenteredPage>
  )
}
