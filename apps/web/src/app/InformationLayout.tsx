import type { ReactNode } from "react"
import { PublicPage } from "@/app/PublicPage"
import { useSession } from "@/core/auth/session"
import { useSaveLocalePreference } from "@/core/i18n/locale-preference"
import { LocaleSwitcher } from "@/core/i18n/locale-switcher"
import { BackToHome } from "@/core/navigation/BackToHome"

/** Public information stays at the same URL, but members read it inside the app shell. */
export function InformationLayout({ children }: { children: ReactNode }) {
  const session = useSession()
  const preference = useSaveLocalePreference()

  if (!session) return <PublicPage wide>{children}</PublicPage>
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <BackToHome />
        <LocaleSwitcher persistLocale={preference.persist} />
      </div>
      {children}
    </main>
  )
}
