import { useSuspenseQuery } from "@tanstack/react-query"
import { Reveal } from "@/shared/ui/Reveal"
import { AccountSettingsTabs } from "./AccountSettingsTabs"
import { PushNotificationSettings } from "./notifications"
import { LanguageSettings, ProfileSettings, ReadReceiptSettings } from "./profile"
import { accountSessionQuery, type AccountSettingsTab } from "./queries"
import { PasskeySettings, PasswordSettings, SessionsSettings, TwoFactorSettings } from "./security"

export function AccountSettings({ tab }: { tab: AccountSettingsTab }) {
  return (
    <AccountSettingsTabs
      tab={tab}
      profile={<ProfileTab />}
      security={<SecurityTab />}
      notifications={
        <Reveal>
          <PushNotificationSettings />
        </Reveal>
      }
    />
  )
}

function ProfileTab() {
  const { data } = useSuspenseQuery(accountSessionQuery)
  return (
    <div className="flex flex-col gap-3">
      <ProfileSettings member={data.user} />
      <LanguageSettings />
      <ReadReceiptSettings />
    </div>
  )
}

function SecurityTab() {
  const { data } = useSuspenseQuery(accountSessionQuery)
  return (
    <>
      <PasswordSettings />
      <PasskeySettings />
      <TwoFactorSettings enabled={Boolean(data.user.twoFactorEnabled)} />
      <SessionsSettings currentSessionToken={data.session.token} />
    </>
  )
}
