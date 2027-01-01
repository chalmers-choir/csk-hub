import type { OidcClient } from "@csk-hub/api-client"
import { useTranslations } from "@/core/i18n/translations"
import { Badge } from "@/shared/ui/base/badge"

export function ClientStatus({ client }: { client: OidcClient }) {
  const t = useTranslations("OidcClients")
  return (
    <Badge variant={client.disabled ? "destructive" : "outline"}>
      {client.disabled ? t("disabled") : t("enabled")}
    </Badge>
  )
}
