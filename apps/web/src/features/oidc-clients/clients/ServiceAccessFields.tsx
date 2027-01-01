import { useTranslations } from "@/core/i18n/translations"
import { FieldLegend, FieldSet } from "@/shared/ui/base/field"
import type { ApiResource } from "../queries"
import { ScopeOption, toggle } from "./ScopeOption"

/** The APIs a service may call on its own, without a member signed in. */
export function ServiceAccessFields({
  resources,
  scopes,
  onScopesChange
}: {
  resources: ApiResource[]
  scopes: string[]
  onScopesChange: (scopes: string[]) => void
}) {
  const t = useTranslations("OidcClients")
  return (
    <FieldSet className="gap-3">
      <FieldLegend variant="label">{t("apiResources")}</FieldLegend>
      <p className="text-sm text-muted-foreground">{t("apiWarning")}</p>
      {resources.length === 0 ? <p>{t("noResources")}</p> : null}
      {resources.map((resource) => (
        <div key={resource.identifier} className="space-y-3 rounded-lg border p-3">
          <p className="font-medium">
            {resource.name} {resource.disabled ? t("disabled") : null}
          </p>
          <code className="block break-all text-xs text-muted-foreground">{resource.identifier}</code>
          {resource.scopes
            .filter((scope) => scope.startsWith("api:"))
            .map((scope) => (
              <ScopeOption
                key={scope}
                id={`oidc-api-${scope}`}
                label={resource.name}
                code={scope}
                checked={scopes.includes(scope)}
                onChange={(on) => onScopesChange(toggle(scopes, scope, on))}
              />
            ))}
        </div>
      ))}
    </FieldSet>
  )
}
