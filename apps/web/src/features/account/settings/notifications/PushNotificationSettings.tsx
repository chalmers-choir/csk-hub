import { useMutation, useQuery } from "@tanstack/react-query"
import { type ReactNode, useState } from "react"
import { useSession, sessionScope } from "@/core/auth/session"
import { notificationPreferencesQuery } from "./queries"
import { useTranslations } from "@/core/i18n/translations"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Input } from "@/shared/ui/base/input"
import { Spinner } from "@/shared/ui/base/spinner"
import { type DevicePush, devicePushEnabled, disablePush, enablePush, removeFromBrowser } from "./device-push"
import { NotificationPreferenceSettings } from "./NotificationPreferenceSettings"
import { sendPushNotificationTest } from "./push-subscriptions"
import { useDevicePush } from "./use-device-push"

type Change = ReturnType<typeof useDevicePush>["change"]

export function PushNotificationSettings() {
  const t = useTranslations("PushNotifications")
  const common = useTranslations("Common")
  const { device, change, refresh, supported } = useDevicePush()
  const scope = sessionScope(useSession())
  // Keep the account's choices warm even before this browser is activated.
  const preferences = useQuery({ ...notificationPreferencesQuery(scope), enabled: supported })
  if (!supported) return <p className="text-sm text-muted-foreground">{t("notSupported")}</p>

  const push = device.data
  return (
    <div className="grid gap-3">
      <Card size="sm">
        <CardHeader>
          <CardTitle>{t("settingsTitle")}</CardTitle>
          <CardDescription>{t("settingsDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!push || (push.binding === "unknown" && device.isFetching) ? (
            <Spinner aria-label={common("loading")} />
          ) : push.binding === "unknown" ? (
            <UnknownDevice subscription={push.subscription} change={change} onRetry={refresh} />
          ) : devicePushEnabled(push) ? (
            <EnabledDevice subscription={push.subscription} change={change} />
          ) : (
            <DisabledDevice push={push} change={change} />
          )}
          {change.isError ? <Failure>{t(change.error.kind)}</Failure> : null}
        </CardContent>
      </Card>
      {push && devicePushEnabled(push) ? (
        <NotificationPreferenceSettings scope={scope} preferences={preferences} />
      ) : null}
    </div>
  )
}

function EnabledDevice({ subscription, change }: { subscription: PushSubscription; change: Change }) {
  const t = useTranslations("PushNotifications")
  return (
    <>
      <p className="text-sm text-muted-foreground">{t("enabled")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => change.mutate(() => disablePush(subscription))}
          disabled={change.isPending}
        >
          {change.isPending ? t("saving") : t("disable")}
        </Button>
      </div>
      <TestNotification disabled={change.isPending} />
    </>
  )
}

function DisabledDevice({ push: { subscription, binding, permission }, change }: { push: DevicePush; change: Change }) {
  const t = useTranslations("PushNotifications")
  if (binding === "unsupported")
    return (
      <>
        <p className="text-sm text-muted-foreground">{t("unsupportedSubscription")}</p>
        <RemoveFromBrowser subscription={subscription} change={change} />
      </>
    )

  if (permission === "denied") {
    return (
      <>
        <p className="text-sm font-medium">{t("blocked")}</p>
        <p className="text-sm text-muted-foreground">{t("blockedHelp")}</p>
        {subscription && binding === "bound" ? (
          <Button
            type="button"
            variant="outline"
            disabled={change.isPending}
            onClick={() => change.mutate(() => disablePush(subscription))}
          >
            {change.isPending ? t("saving") : t("disable")}
          </Button>
        ) : (
          <RemoveFromBrowser subscription={subscription} change={change} />
        )}
      </>
    )
  }

  const [idle, busy] = subscription ? [t("reconnect"), t("reconnecting")] : [t("enable"), t("enabling")]
  return (
    <>
      <p className="text-sm text-muted-foreground">{subscription ? t("unbound") : t("disabled")}</p>
      <Button
        type="button"
        className="w-fit"
        onClick={() => change.mutate(() => enablePush(subscription))}
        disabled={change.isPending}
      >
        {change.isPending ? <Spinner aria-hidden="true" /> : null}
        {change.isPending ? busy : idle}
      </Button>
      <RemoveFromBrowser subscription={subscription} change={change} />
    </>
  )
}

function UnknownDevice({
  subscription,
  change,
  onRetry
}: {
  subscription: PushSubscription | null
  change: Change
  onRetry: () => void
}) {
  const t = useTranslations("PushNotifications")
  return (
    <>
      <p className="text-sm text-muted-foreground">{t("bindingUnknown")}</p>
      <Button type="button" onClick={onRetry} disabled={change.isPending}>
        {t("retry")}
      </Button>
      <RemoveFromBrowser subscription={subscription} change={change} />
      <Failure>{t("deviceEnableFailed")}</Failure>
    </>
  )
}

function RemoveFromBrowser({ subscription, change }: { subscription: PushSubscription | null; change: Change }) {
  const t = useTranslations("PushNotifications")
  if (!subscription) return null
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => change.mutate(() => removeFromBrowser(subscription))}
      disabled={change.isPending}
    >
      {change.isPending ? t("saving") : t("removeFromBrowser")}
    </Button>
  )
}

function TestNotification({ disabled }: { disabled: boolean }) {
  const t = useTranslations("PushNotifications")
  const [message, setMessage] = useState("")
  const test = useMutation({
    mutationFn: () => sendPushNotificationTest(message.trim() || t("defaultTestMessage")),
    onSuccess: (result) => {
      if (result.success) setMessage("")
    }
  })
  const failure = test.isError ? "testSendFailed" : test.data?.success === false ? test.data.error : undefined
  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          placeholder={t("testMessagePlaceholder")}
          maxLength={500}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          disabled={disabled || test.isPending}
        />
        <Button type="button" onClick={() => test.mutate()} disabled={disabled || test.isPending}>
          {test.isPending ? t("sending") : t("sendTest")}
        </Button>
      </div>
      {failure ? <Failure>{t(failure)}</Failure> : null}
      {test.data?.success ? <Success>{t("testSent")}</Success> : null}
    </>
  )
}

function Failure({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  )
}

function Success({ children }: { children: ReactNode }) {
  return (
    <Alert>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  )
}
