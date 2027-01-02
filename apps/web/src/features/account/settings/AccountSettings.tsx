import { useSuspenseQuery } from "@tanstack/react-query"
import { AccountSettingsTabs } from "./AccountSettingsTabs"
import { PushNotificationSettings } from "./notifications"
import { LanguageSettings, ProfileSettings, ReadReceiptSettings } from "./profile"
import { accountSessionQuery, type AccountSettingsTab } from "./queries"
import { PasskeySettings, PasswordSettings, SessionsSettings, TwoFactorSettings } from "./security"

export function AccountSettings({ tab }: { tab: AccountSettingsTab }) {
  const { data } = useSuspenseQuery(accountSessionQuery)

  return (
    <AccountSettingsTabs
      tab={tab}
      profile={
        <div className="flex flex-col gap-3">
          <ProfileSettings member={data.user} />
          <LanguageSettings />
          <ReadReceiptSettings />
        </div>
      }
      security={
        <>
          <PasswordSettings />
          <PasskeySettings />
          <TwoFactorSettings enabled={Boolean(data.user.twoFactorEnabled)} />
          <SessionsSettings currentSessionToken={data.session.token} />
        </>
      }
      notifications={<PushNotificationSettings />}
    />
  )
}
