import { useNavigate } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Reveal } from "@/shared/ui/Reveal"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/base/tabs"
import { NotificationAttentionDot, usePushAttention } from "./notifications"
import type { AccountSettingsTab } from "./queries"

export function AccountSettingsTabs({
  tab,
  profile,
  security,
  notifications
}: {
  tab: AccountSettingsTab
  profile: ReactNode
  security: ReactNode
  notifications: ReactNode
}) {
  const t = useTranslations("AccountSettings")
  const notificationsCopy = useTranslations("PushNotifications")
  const navigate = useNavigate({ from: "/me/settings" })
  const setupNeeded = usePushAttention()
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        if (value === "profile" || value === "security" || value === "notifications")
          void navigate({ search: { tab: value === "profile" ? undefined : value }, replace: true })
      }}
      className="gap-4"
    >
      <TabsList className="w-full" aria-label={t("pageTitle")}>
        <TabsTrigger value="profile">{t("profileTab")}</TabsTrigger>
        <TabsTrigger value="security">{t("securityTab")}</TabsTrigger>
        <TabsTrigger
          value="notifications"
          aria-description={setupNeeded ? notificationsCopy("setupAttention") : undefined}
        >
          {t("notificationsTab")}
          {setupNeeded ? <NotificationAttentionDot /> : null}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="profile">
        <Reveal>{profile}</Reveal>
      </TabsContent>
      <TabsContent value="security">
        <Reveal className="flex flex-col gap-3">{security}</Reveal>
      </TabsContent>
      <TabsContent value="notifications">{notifications}</TabsContent>
    </Tabs>
  )
}
