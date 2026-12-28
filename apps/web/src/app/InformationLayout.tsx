import { Link } from "@tanstack/react-router"
import { ArrowLeftIcon } from "lucide-react"
import type { ReactNode } from "react"
import { PublicPage } from "@/app/PublicPage"
import { useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"

/** Public information stays at the same URL, but members read it inside the app shell. */
export function InformationLayout({ children }: { children: ReactNode }) {
  const session = useSession()
  const t = useTranslations("Errors")

  if (!session) return <PublicPage wide>{children}</PublicPage>
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-6 sm:px-8">
      <Link
        to="/"
        className="flex w-fit items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" aria-hidden="true" />
        {t("home")}
      </Link>
      {children}
    </main>
  )
}
