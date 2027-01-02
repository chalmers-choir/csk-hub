import { useLocation, useRouter } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { Reveal, RevealPageContext } from "@/shared/ui/Reveal"
import { revealPage } from "./page-movement"
import { PublicPage } from "./PublicPage"
import { useSession } from "@/core/auth/session"
import { useSaveLocalePreference } from "@/core/i18n/locale-preference"
import { LocaleSwitcher } from "@/core/i18n/LocaleSwitcher"
import { BackToHome } from "@/core/navigation/BackToHome"

/** Public information stays at the same URL, but members read it inside the app shell. */
export function InformationLayout({ children }: { children: ReactNode }) {
  const session = useSession()
  const preference = useSaveLocalePreference()
  const router = useRouter()
  const entryKey = useLocation({ select: (location) => location.state.__TSR_key })
  const content = <Reveal>{children}</Reveal>

  // Public pages are outside PageScroller but should likewise suppress their reveal on native history traversal.
  if (!session)
    return (
      <PublicPage wide>
        <RevealPageContext.Provider value={revealPage(router, entryKey)}>{content}</RevealPageContext.Provider>
      </PublicPage>
    )
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-6 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <BackToHome />
        <LocaleSwitcher persistLocale={preference.persist} />
      </div>
      {content}
    </main>
  )
}
