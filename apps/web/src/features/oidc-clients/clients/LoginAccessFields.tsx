import { type ClaimGroupId, claimGroups, standardLoginScopes } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { useTranslations } from "@/core/i18n/translations"
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/shared/ui/base/field"
import { Textarea } from "@/shared/ui/base/textarea"
import type { ApiResource } from "../queries"
import { ScopeOption, toggle } from "./ScopeOption"

/** Where members are sent after signing in, and what the application learns about them or may do for them. */
export function LoginAccessFields({
  resources,
  redirectUrls,
  onRedirectUrlsChange,
  scopes,
  onScopesChange,
  enabledClaimGroups,
  onClaimGroupsChange
}: {
  resources: ApiResource[]
  redirectUrls: string
  onRedirectUrlsChange: (urls: string) => void
  scopes: string[]
  onScopesChange: (scopes: string[]) => void
  enabledClaimGroups: ClaimGroupId[]
  onClaimGroupsChange: (groups: ClaimGroupId[]) => void
}) {
  const t = useTranslations("OidcClients")
  const userScopes = resources.flatMap((resource) =>
    resource.scopes.filter((scope) => scope.startsWith("user:")).map((scope) => ({ scope, api: resource.name }))
  )

  return (
    <div className="flex flex-col gap-4 border-l pl-4">
      <Field>
        <FieldLabel htmlFor="redirectUrls">{t("redirectUrls")}</FieldLabel>
        <Textarea
          id="redirectUrls"
          required
          value={redirectUrls}
          onChange={(event) => onRedirectUrlsChange(event.target.value)}
        />
      </Field>
      <p className="text-sm text-muted-foreground">{t("redirectHelp")}</p>
      <FieldSet className="gap-3">
        <FieldLegend variant="label">{t("readAboutUser")}</FieldLegend>
        {standardLoginScopes.map((scope) => (
          <ScopeOption
            key={scope}
            id={`oidc-scope-${scope}`}
            label={t(`scopes.${scope}`)}
            code={scope}
            checked={scopes.includes(scope)}
            onChange={(on) => onScopesChange(toggle(scopes, scope, on))}
          />
        ))}
        {claimGroups.map(({ id }) => (
          <ScopeOption
            key={id}
            id={`oidc-claim-${id}`}
            label={t(`claimGroups.${id}.title`)}
            description={t(`claimGroups.${id}.description`)}
            code={id}
            checked={enabledClaimGroups.includes(id)}
            onChange={(on) => onClaimGroupsChange(toggle(enabledClaimGroups, id, on))}
          />
        ))}
      </FieldSet>
      <FieldSet className="gap-3">
        <FieldLegend variant="label">{t("resourcesOnBehalf")}</FieldLegend>
        {userScopes.length === 0 ? <p className="text-sm text-muted-foreground">{t("noResources")}</p> : null}
        {userScopes.map(({ scope, api }) => (
          <ScopeOption
            key={scope}
            id={`oidc-scope-${scope}`}
            label={api}
            code={scope}
            checked={scopes.includes(scope)}
            onChange={(on) => onScopesChange(toggle(scopes, scope, on))}
          />
        ))}
      </FieldSet>
    </div>
  )
}
