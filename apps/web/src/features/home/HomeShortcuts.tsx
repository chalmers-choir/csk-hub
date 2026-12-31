import { applicationOrigin } from "@chalmers-choir/runtime"
import { Link } from "@tanstack/react-router"
import {
  BeerIcon,
  BookOpenIcon,
  CircleHelpIcon,
  type LucideIcon,
  NewspaperIcon,
  ShieldCheckIcon,
  UsersIcon
} from "lucide-react"
import { useEnvironment } from "@/core/api-client/environment"
import { useTranslations } from "@/core/i18n/translations"
import { buttonVariants } from "@/shared/ui/base/button"
import { cn } from "@/shared/utils"

const shortcutClassName = cn(
  buttonVariants({ variant: "ghost", size: "lg" }),
  "h-auto min-h-24 w-full flex-col gap-2 bg-card p-4 text-center whitespace-normal text-card-foreground shadow-md ring-1 ring-foreground/5 dark:ring-foreground/10"
)

function ShortcutContent({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <>
      <Icon aria-hidden="true" className="size-6 text-primary" />
      {label}
    </>
  )
}

export function HomeShortcuts() {
  const environment = useEnvironment()
  const t = useTranslations()
  const showApps = environment === "development" || environment === "staging" || environment === "production"

  return (
    <nav aria-label={t("HomePage.shortcuts.label")} className="grid grid-cols-2 gap-4 md:grid-cols-3">
      <Link to="/members" className={shortcutClassName}>
        <ShortcutContent icon={UsersIcon} label={t("Navigation.members")} />
      </Link>
      {showApps ? (
        <>
          <a href={applicationOrigin("klokkylen", environment)} className={shortcutClassName}>
            <ShortcutContent icon={BeerIcon} label={t("HomePage.shortcuts.klokkylen")} />
          </a>
          <a href={applicationOrigin("utantill", environment)} className={shortcutClassName}>
            <ShortcutContent icon={BookOpenIcon} label={t("HomePage.shortcuts.utantill")} />
          </a>
        </>
      ) : null}
      <Link to="/changelog" className={shortcutClassName}>
        <ShortcutContent icon={NewspaperIcon} label={t("WhatsNew.history")} />
      </Link>
      <Link to="/support" className={shortcutClassName}>
        <ShortcutContent icon={CircleHelpIcon} label={t("Public.info.supportTitle")} />
      </Link>
      <Link to="/privacy" className={shortcutClassName}>
        <ShortcutContent icon={ShieldCheckIcon} label={t("Public.info.privacyTitle")} />
      </Link>
    </nav>
  )
}
