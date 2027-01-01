import { useSuspenseQuery } from "@tanstack/react-query"
import { AccountSettingsTabs } from "./AccountSettingsTabs"
import { PushNotificationSettings } from "./notifications"
import { LanguageSettings, ProfileSettings } from "./profile"
import { StyleSettings } from "./profile/StyleSettings"
import { accountSessionQuery } from "./queries"
import { PasskeySettings, PasswordSettings, SessionsSettings, TwoFactorSettings } from "./security"

export function AccountSettings() {
  const { data } = useSuspenseQuery(accountSessionQuery)

  return (
    <AccountSettingsTabs
      profile={
        <div className="flex flex-col gap-3">
          <ProfileSettings member={data.user} />
          <LanguageSettings />
          <StyleSettings />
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
