import type { OidcClient } from "@csk-hub/api-client"
import { useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { ClientStatus } from "./ClientStatus"

/** One application, with what it may reach. It must be disabled before it can be deleted. */
export function ClientCard({
  client,
  disabled,
  onEdit,
  onRotate,
  onToggle,
  onDelete
}: {
  client: OidcClient
  disabled: boolean
  onEdit: () => void
  onRotate: () => void
  onToggle: () => void
  onDelete: () => void
}) {
  const t = useTranslations("OidcClients")
  const apiScopes = [...client.clientCredentialsScopes, ...client.scopes.filter((scope) => scope.startsWith("user:"))]

  return (
    <Card className="gap-3 shadow-none">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span>{client.name}</span>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{client.signIn ? t("login") : t("service")}</Badge>
            <ClientStatus client={client} />
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm empty:hidden">
          {apiScopes.map((scope) => (
            <code key={scope} className="break-all rounded bg-muted px-2 py-1 text-xs">
              {scope}
            </code>
          ))}
        </div>
        <code className="break-all text-sm">{client.id}</code>
        {client.signIn
          ? client.redirectUrls.map((url) => (
              <p key={url} className="break-all text-sm text-muted-foreground">
                {url}
              </p>
            ))
          : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={disabled} onClick={onEdit}>
            {t("edit")}
          </Button>
          <Button variant="outline" disabled={disabled} onClick={onRotate}>
            {t("rotate")}
          </Button>
          <Button variant="outline" disabled={disabled} onClick={onToggle}>
            {client.disabled ? t("enable") : t("disable")}
          </Button>
          {client.disabled ? (
            <Button variant="destructive" disabled={disabled} onClick={onDelete}>
              {t("delete")}
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
