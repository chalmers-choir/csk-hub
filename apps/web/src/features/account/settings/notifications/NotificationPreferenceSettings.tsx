import {
  updateNotificationPreferences,
  type NotificationPreferences,
  type NotificationPreferencesUpdate
} from "@csk-hub/api-client"
import { useMutation, type UseQueryResult } from "@tanstack/react-query"
import { read } from "@/core/api-client/result"
import type { sessionScope } from "@/core/auth/session"
import { notificationPreferencesQuery } from "./queries"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Switch } from "@/shared/ui/base/switch"

export function NotificationPreferenceSettings({
  scope,
  preferences
}: {
  scope: ReturnType<typeof sessionScope>
  preferences: UseQueryResult<NotificationPreferences>
}) {
  const t = useTranslations("PushNotifications")
  const query = notificationPreferencesQuery(scope)
  const update = useMutation({
    mutationFn: (body: NotificationPreferencesUpdate) => read(updateNotificationPreferences({ body })),
    onMutate: (_, { client }) => client.cancelQueries(query),
    onSuccess: async (saved, _, __, { client }) => {
      await client.cancelQueries(query)
      client.setQueryData(query.queryKey, saved)
    },
    onError: (_, __, ___, { client }) => {
      void client.invalidateQueries(query)
    }
  })
  const data = preferences.data
  const pending = update.isPending ? update.variables : undefined
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{t("preferencesTitle")}</CardTitle>
        <CardDescription>{t("preferencesDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3" aria-busy={!data && !preferences.isError}>
        <PreferenceSwitch
          id="notify-messages"
          label={t("notifyMessages")}
          description={t("notifyMessagesDescription")}
          checked={pending?.notifyMessages ?? data?.notifyMessages}
          loading={!data && !preferences.isError}
          disabled={update.isPending}
          onChange={(notifyMessages) => update.mutate({ notifyMessages })}
        />
        <hr className="border-border" />
        <PreferenceSwitch
          id="notify-posts"
          label={t("notifyPosts")}
          description={t("notifyPostsDescription")}
          checked={pending?.notifyPosts ?? data?.notifyPosts}
          loading={!data && !preferences.isError}
          disabled={update.isPending}
          onChange={(notifyPosts) => update.mutate({ notifyPosts })}
        />
        {!data && preferences.isError ? (
          <div className="grid gap-2">
            <p role="alert" className="text-sm text-destructive">
              {t("preferencesLoadFailed")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-fit"
              onClick={() => void preferences.refetch()}
            >
              {t("retry")}
            </Button>
          </div>
        ) : null}
        {update.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {t("preferencesSaveFailed")}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}

function PreferenceSwitch({
  id,
  label,
  description,
  checked,
  loading,
  disabled,
  onChange
}: {
  id: string
  label: string
  description: string
  checked?: boolean
  loading: boolean
  disabled: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        <p id={`${id}-description`} className="text-sm text-muted-foreground">
          {description}
        </p>
      </div>
      {checked === undefined ? (
        loading ? (
          <Skeleton className="h-5 w-11 shrink-0 rounded-full" />
        ) : null
      ) : (
        <Switch
          id={id}
          aria-describedby={`${id}-description`}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onChange}
        />
      )}
    </div>
  )
}
