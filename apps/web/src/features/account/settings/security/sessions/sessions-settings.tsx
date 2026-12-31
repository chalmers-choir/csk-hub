import { useCallback, useEffect, useState } from "react"
import { authClient } from "@/core/auth/auth-client"
import { useSessionChanged } from "@/core/auth/session-sync"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { logout } from "@/core/navigation/logout"
import { loginPath } from "@/core/navigation/navigation-utils"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"

type Session = NonNullable<Awaited<ReturnType<typeof authClient.listSessions>>["data"]>[number]

export function SessionsSettings({ currentSessionToken }: { currentSessionToken: string }) {
  const t = useTranslations("AccountSettings")
  const common = useTranslations("Common")
  const format = useFormatter()
  const sessionChanged = useSessionChanged()
  const [sessions, setSessions] = useState<Session[]>([])
  const [error, setError] = useState<string>()
  const [pendingToken, setPendingToken] = useState<string>()

  // Kept: the compiler skips this component (it has try/finally), and the effect below depends on this function.
  const loadSessions = useCallback(async () => {
    setError(undefined)
    const result = await authClient.listSessions()
    if (result.data) setSessions(result.data)
    if (result.error) setError(t("sessionsLoadFailed"))
  }, [t])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  async function revoke(token: string) {
    setPendingToken(token)
    setError(undefined)
    try {
      const current = token === currentSessionToken
      const result = current ? await logout() : await authClient.revokeSession({ token })
      if (result.error) setError(t("sessionRevokeFailed"))
      else if (current) await sessionChanged(loginPath())
      else await loadSessions()
    } catch {
      setError(t("sessionRevokeFailed"))
    } finally {
      setPendingToken(undefined)
    }
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{t("sessionsTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {sessions.map((session) => {
          const current = session.token === currentSessionToken
          return (
            <div key={session.token} className="flex flex-col gap-2 rounded-2xl border p-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="wrap-break-word font-medium">{session.userAgent || t("unknownDevice")}</p>
                  {current ? <Badge variant="secondary">{t("thisDevice")}</Badge> : null}
                </div>
                <Button
                  type="button"
                  variant={current ? "outline" : "destructive"}
                  size="sm"
                  onClick={() => void revoke(session.token)}
                  disabled={pendingToken === session.token}
                >
                  {pendingToken === session.token ? t("signingOut") : current ? t("signOut") : common("delete")}
                </Button>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2 border-t pt-2 text-sm text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">{t("ipAddress")}</span>{" "}
                  {session.ipAddress || t("unknown")}
                </p>
                <p>
                  <span className="font-medium text-foreground">{t("expires")}</span>{" "}
                  {format.dateTime(session.expiresAt, { dateStyle: "medium", timeStyle: "short" })}
                </p>
              </div>
            </div>
          )
        })}
        {sessions.length === 0 ? <p className="text-sm text-muted-foreground">{t("noSessions")}</p> : null}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}
