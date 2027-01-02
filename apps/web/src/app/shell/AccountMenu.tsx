import { MemberAvatar } from "@/shared/ui/MemberAvatar"
import { Link } from "@tanstack/react-router"
import { BellIcon, LogOutIcon, SettingsIcon, UserRoundIcon } from "lucide-react"
import { motion } from "motion/react"
import { useState, useSyncExternalStore } from "react"
import { useSessionChanged } from "@/core/auth/session-sync"
import { useTranslations } from "@/core/i18n/translations"
import { ThemeButtons } from "@/core/theme/ThemeButtons"
import { toast } from "@/shared/ui/base/toast"
import { logout } from "@/core/navigation/logout"
import { NotificationAttentionDot, usePushAttention } from "@/features/account/settings/notifications"
import { MorphMenu, reveal } from "./MorphMenu"
import { loginPath } from "@/core/navigation/navigation-utils"
import { springs } from "@/shared/ui/motion"

type AccountUser = { name: string; image?: string | null }

const itemClass =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3 py-2 text-sm font-medium outline-none hover:bg-foreground/10 focus-visible:bg-foreground/10 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0"

/** Morphs on its own between the button and the open panel. */
function UserAvatar({ user, online }: { user: AccountUser; online: boolean }) {
  return (
    <motion.span
      layoutId="account-avatar"
      transition={springs.morph}
      aria-hidden="true"
      className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
    >
      <MemberAvatar name={user.name} image={user.image ?? null} className="size-full" />
      {online ? (
        <span
          data-self-online=""
          aria-hidden="true"
          className="pointer-events-none absolute right-0.5 bottom-0.5 size-2.5 rounded-full bg-success ring-2 ring-background"
        />
      ) : null}
    </motion.span>
  )
}

function subscribeConnectivity(onChange: () => void) {
  window.addEventListener("online", onChange)
  window.addEventListener("offline", onChange)
  return () => {
    window.removeEventListener("online", onChange)
    window.removeEventListener("offline", onChange)
  }
}

export function AccountMenu({ user }: { user: AccountUser }) {
  const t = useTranslations("Navigation")
  const notificationsCopy = useTranslations("PushNotifications")
  const setupNeeded = usePushAttention()
  const realtime = useTranslations("Realtime")
  // This menu is only rendered for the current signed-in member. Show their local connection state,
  // without treating a presence lookup about oneself as another server read.
  const online = useSyncExternalStore(subscribeConnectivity, () => navigator.onLine)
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
      buttonDescription={online ? realtime("online") : undefined}
      panelLabel={t("myAccount")}
      panelDescription={online ? realtime("online") : undefined}
      button={<UserAvatar user={user} online={online} />}
      buttonClassName="flex items-center justify-center"
      panelClassName="top-0 left-0 w-56 md:-top-2 md:-right-2 md:left-auto"
    >
      {(close) => (
        <>
          <div className="flex flex-col items-center gap-3 px-3 pt-3 pb-2">
            <UserAvatar user={user} online={online} />
            <motion.p {...reveal} className="max-w-full truncate text-sm font-medium">
              {user.name}
            </motion.p>
          </div>
          <motion.div {...reveal} className="flex flex-col gap-0.5">
            <Link to="/me" className={itemClass} onClick={() => close()}>
              <UserRoundIcon />
              {t("myAccount")}
            </Link>
            <Link
              to="/me/settings"
              className={itemClass}
              aria-description={setupNeeded ? notificationsCopy("setupAttention") : undefined}
              onClick={() => close()}
            >
              <span className="relative">
                <SettingsIcon />
                {setupNeeded ? <NotificationAttentionDot /> : null}
              </span>
              {t("routes.accountSettings")}
            </Link>
            {setupNeeded ? (
              <Link to="/me/settings" search={{ tab: "notifications" }} className={itemClass} onClick={() => close()}>
                <BellIcon />
                {notificationsCopy("enable")}
              </Link>
            ) : null}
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
