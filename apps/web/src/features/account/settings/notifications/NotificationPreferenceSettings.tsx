import {
  getNotificationPreferences,
  updateNotificationPreferences,
  type NotificationPreferencesUpdate
} from "@csk-hub/api-client"
import { queryOptions, useMutation, useQuery } from "@tanstack/react-query"
import { BRIEFLY_FRESH } from "@/core/api-client/freshness"
import { read } from "@/core/api-client/result"
import { sessionQuery, sessionScope } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Switch } from "@/shared/ui/base/switch"

function notificationPreferencesQuery(scope: ReturnType<typeof sessionScope>) {
  return queryOptions({
    queryKey: ["account", "notification-preferences", scope],
    queryFn: ({ signal }) => read(getNotificationPreferences({ signal })),
    staleTime: BRIEFLY_FRESH,
    refetchOnWindowFocus: true
  })
}

export function NotificationPreferenceSettings() {
  const t = useTranslations("PushNotifications")
  const { data: session } = useQuery({ ...sessionQuery, enabled: false })
  const query = notificationPreferencesQuery(sessionScope(session))
  const preferences = useQuery(query)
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
      <CardContent className="grid gap-3">
        {data ? (
          <>
            <PreferenceSwitch
              id="notify-messages"
              label={t("notifyMessages")}
              description={t("notifyMessagesDescription")}
              checked={pending?.notifyMessages ?? data.notifyMessages}
              disabled={update.isPending}
              onChange={(notifyMessages) => update.mutate({ notifyMessages })}
            />
            <hr className="border-border" />
            <PreferenceSwitch
              id="notify-posts"
              label={t("notifyPosts")}
              description={t("notifyPostsDescription")}
              checked={pending?.notifyPosts ?? data.notifyPosts}
              disabled={update.isPending}
              onChange={(notifyPosts) => update.mutate({ notifyPosts })}
            />
          </>
        ) : preferences.isError ? (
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
        ) : (
          <div className="grid gap-3" aria-busy="true" aria-label={t("preferencesTitle")}>
            {[0, 1].map((index) => (
              <div key={index} className="flex items-center justify-between gap-4">
                <div className="grid flex-1 gap-1.5">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-4 w-3/4" />
                </div>
                <Skeleton className="h-5 w-11 rounded-full" />
              </div>
            ))}
          </div>
        )}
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
  disabled,
  onChange
}: {
  id: string
  label: string
  description: string
  checked: boolean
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
      <Switch
        id={id}
        aria-describedby={`${id}-description`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  )
}
