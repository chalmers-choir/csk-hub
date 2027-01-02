import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { AccountSettings } from "./AccountSettings"
import { AccountSettingsSkeleton } from "./AccountSettingsSkeleton"
import type { AccountSettingsTab } from "./queries"

function SettingsPage({ children, busy }: { children: ReactNode; busy?: boolean }) {
  const t = useTranslations("AccountSettings")
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-8 sm:px-6" aria-busy={busy}>
      <h1 className="font-heading text-2xl font-semibold">{t("pageTitle")}</h1>
      {children}
    </main>
  )
}

export function AccountSettingsScreen({ tab }: { tab: AccountSettingsTab }) {
  return (
    <SettingsPage>
      <AccountSettings tab={tab} />
    </SettingsPage>
  )
}

export function AccountSettingsPending() {
  return (
    <SettingsPage busy>
      <AccountSettingsSkeleton />
    </SettingsPage>
  )
}
