import { MemberAvatar } from "@/shared/ui/member-avatar"
import { Link } from "@tanstack/react-router"
import { LogOutIcon, SettingsIcon, UserRoundIcon } from "lucide-react"
import { motion } from "motion/react"
import { useState } from "react"
import { useSessionChanged } from "@/core/auth/session-sync"
import { useTranslations } from "@/core/i18n/translations"
import { ThemeButtons } from "@/core/theme/ThemeButtons"
import { toast } from "@/shared/ui/base/toast"
import { logout } from "./logout"
import { MorphMenu, reveal, spring } from "./MorphMenu"
import { loginPath } from "./navigation-utils"

type AccountUser = { name: string; image?: string | null }

const itemClass =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3 py-2 text-sm font-medium outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0"

/** Morphs on its own between the button and the open panel. */
function UserAvatar({ user }: { user: AccountUser }) {
  return (
    <motion.span
      layoutId="account-avatar"
      transition={spring}
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground"
    >
      <MemberAvatar name={user.name} image={user.image ?? null} className="size-full" />
    </motion.span>
  )
}

export function AccountMenu({ user }: { user: AccountUser }) {
  const t = useTranslations("Navigation")
  const sessionChanged = useSessionChanged()
  const [isPending, setIsPending] = useState(false)
  async function handleLogout() {
    setIsPending(true)
    try {
      const result = await logout()
      if (result.error) {
        toast.add({ type: "error", title: t("logoutFailed") })
        return
      }
      await sessionChanged(loginPath())
    } catch {
      toast.add({ type: "error", title: t("logoutFailed") })
    } finally {
      setIsPending(false)
    }
  }

  return (
    <MorphMenu
      layoutId="account-menu"
      buttonLabel={t("myAccount")}
      panelLabel={t("myAccount")}
      button={<UserAvatar user={user} />}
      // In its ring, the avatar lets the glass show through, so the two read as one disc. Below `md` a smaller floating
      // disc, like the menu button's.
      buttonClassName="overflow-hidden *:bg-transparent max-md:glass max-md:-inset-0.5 max-md:bg-background/60 max-md:p-px max-md:before:hidden md:avatar-ring md:-inset-2 md:p-1.75"
      panelClassName="top-0 left-0 w-56 md:-top-2 md:-right-2 md:left-auto"
    >
      {(close) => (
        <>
          <div className="flex flex-col items-center gap-3 px-3 pt-3 pb-2">
            <UserAvatar user={user} />
            <motion.p {...reveal} className="max-w-full truncate text-sm font-medium">
              {user.name}
            </motion.p>
          </div>
          <motion.div {...reveal} className="flex flex-col gap-0.5">
            <Link to="/me" className={itemClass} onClick={() => close()}>
              <UserRoundIcon />
              {t("myAccount")}
            </Link>
            <Link to="/me/settings" className={itemClass} onClick={() => close()}>
              <SettingsIcon />
              {t("routes.accountSettings")}
            </Link>
            <div className="flex justify-center py-1">
              <ThemeButtons />
            </div>
            <hr className="mx-3 my-1 border-foreground/5" />
            <button type="button" className={itemClass} disabled={isPending} onClick={handleLogout}>
              <LogOutIcon />
              {isPending ? t("loggingOut") : t("logout")}
            </button>
          </motion.div>
        </>
      )}
    </MorphMenu>
  )
}
