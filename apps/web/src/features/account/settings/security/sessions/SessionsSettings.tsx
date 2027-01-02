import { revokeAccountSession } from "@csk-hub/api-client"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiRequestError } from "@/core/api-client/result"
import { useSessionChanged } from "@/core/auth/session-sync"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { logout } from "@/core/navigation/logout"
import { loginPath } from "@/core/navigation/navigation-utils"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { type AccountSession, accountSessionsQuery } from "../../queries"

/** Where the User is signed in. Ending this device's session signs them out here. */
export function SessionsSettings({ currentSessionId }: { currentSessionId: string }) {
  const t = useTranslations("AccountSettings")
  const queryClient = useQueryClient()
  const sessionChanged = useSessionChanged()
  const { data: sessions, isError: loadFailed } = useQuery(accountSessionsQuery)
  const end = useMutation({
    mutationFn: async ({ id }: { id: string; reauthenticate?: boolean }) => {
      if (id === currentSessionId) {
        const { error } = await logout()
        if (error) throw new Error("Ending the session failed.")
      } else {
        const { error, response } = await revokeAccountSession({ path: { sessionId: id } })
        if (!response?.ok) throw new ApiRequestError(response?.status ?? 0, error)
      }
    },
    onSuccess: (_, { id, reauthenticate }) =>
      id === currentSessionId
        ? sessionChanged(loginPath(reauthenticate ? "/me/settings?tab=security" : undefined))
        : queryClient.invalidateQueries({ queryKey: accountSessionsQuery.queryKey })
  })
  const needsReauthentication = end.error instanceof ApiRequestError && end.error.code === "SESSION_NOT_FRESH"
  const failure = needsReauthentication
    ? t("sessionReauthenticationRequired")
    : end.isError
      ? t("sessionRevokeFailed")
      : loadFailed
        ? t("sessionsLoadFailed")
        : null

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{t("sessionsTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {sessions?.map((session) => (
          <SessionItem
            key={session.id}
            session={session}
            current={session.id === currentSessionId}
            ending={end.isPending && end.variables?.id === session.id}
            onEnd={() => end.mutate({ id: session.id })}
          />
        ))}
        {sessions?.length === 0 ? <p className="text-sm text-muted-foreground">{t("noSessions")}</p> : null}
        {failure ? (
          <Alert variant="destructive">
            <AlertDescription>
              {failure}
              {needsReauthentication ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  disabled={end.isPending}
                  onClick={() => end.mutate({ id: currentSessionId, reauthenticate: true })}
                >
                  {t("sessionReauthenticate")}
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}

function SessionItem({
  session,
  current,
  ending,
  onEnd
}: {
  session: AccountSession
  current: boolean
  ending: boolean
  onEnd: () => void
}) {
  const t = useTranslations("AccountSettings")
  const common = useTranslations("Common")
  const format = useFormatter()
  return (
    <div className="flex flex-col gap-2 rounded-2xl border p-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <p className="wrap-break-word font-medium">{session.userAgent || t("unknownDevice")}</p>
          {current ? <Badge variant="secondary">{t("thisDevice")}</Badge> : null}
        </div>
        <Button type="button" variant={current ? "outline" : "destructive"} size="sm" onClick={onEnd} disabled={ending}>
          {ending ? t("signingOut") : current ? t("signOut") : common("delete")}
        </Button>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 border-t pt-2 text-sm text-muted-foreground">
        <p>
          <span className="font-medium text-foreground">{t("ipAddress")}</span> {session.ipAddress || t("unknown")}
        </p>
        <p>
          <span className="font-medium text-foreground">{t("expires")}</span>{" "}
          {format.dateTime(new Date(session.expiresAt), { dateStyle: "medium", timeStyle: "short" })}
        </p>
      </div>
    </div>
  )
}
