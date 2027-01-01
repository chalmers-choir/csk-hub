import type { OidcClient } from "@csk-hub/api-client"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import type { ApiResource } from "../queries"

/** One registered API, with how many applications hold each of its permissions. */
export function ApiResourceSummary({
  resource,
  clients,
  disabled,
  onEdit,
  onToggle
}: {
  resource: ApiResource
  clients: OidcClient[]
  disabled: boolean
  onEdit: () => void
  onToggle: () => void
}) {
  const t = useTranslations("OidcClients")
  const clientsWith = (scope: string) =>
    clients.filter((client) => client.clientCredentialsScopes.includes(scope) || client.scopes.includes(scope))

  return (
    <section className="space-y-2 py-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="mr-auto font-heading text-lg font-semibold">{resource.name}</h2>
        <Button variant="outline" disabled={disabled} onClick={onEdit}>
          {t("editApi")}
        </Button>
        <Button variant="outline" disabled={disabled} onClick={onToggle}>
          {resource.disabled ? t("enable") : t("disable")}
        </Button>
      </div>
      <code className="block break-all text-sm text-muted-foreground">{resource.identifier}</code>
      {resource.scopes.map((scope) => (
        <div key={scope} className="flex flex-wrap justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
          <code className="break-all">{scope}</code>
          <span>
            {t("applications")} {clientsWith(scope).length}
          </span>
        </div>
      ))}
    </section>
  )
}
