import type { OidcClientCommand } from "@csk-hub/api-client"
import type { UseMutationResult } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import type { CommandError } from "@/shared/forms/command-state"
import { useTypedForm } from "@/shared/forms/Form"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import type { OidcClientError } from "../errors"
import type { ApiResource } from "../queries"

/**
 * Registers an API, or edits the one given. Its address (the audience in issued tokens) has a dialog of its own, since
 * changing it moves every grant along.
 */
export function ApiResourceForm({
  editing,
  resources,
  save,
  disabled,
  onEdit,
  onChangeAudience
}: {
  editing?: ApiResource
  resources: ApiResource[]
  save: UseMutationResult<unknown, CommandError<OidcClientError>, OidcClientCommand>
  disabled: boolean
  onEdit: (resource: ApiResource | undefined) => void
  onChangeAudience: (resource: ApiResource) => void
}) {
  const t = useTranslations("OidcClients")
  const existing =
    save.error?.kind === "resourceAlreadyRegistered" ? findSubmitted(resources, save.variables) : undefined

  const saved = {
    name: editing?.name ?? "",
    origin: editing?.identifier ?? "",
    scopes: editing?.scopes.join("\n") ?? ""
  }
  const form = useTypedForm(saved, ({ name, origin, scopes }) =>
    save.mutate(
      {
        action: editing ? "editResource" : "registerResource",
        name,
        identifier: origin.trim().replace(/\/$/, ""),
        scopes: scopes.trim().split(/\s+/)
      },
      {
        onSuccess: () => {
          form.reset()
          onEdit(undefined)
        }
      }
    )
  )

  return (
    <form
      className="space-y-4 rounded-xl border bg-card p-5"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <h2 className="font-heading text-lg font-semibold">{editing ? t("editApi") : t("register")}</h2>
      <form.AppField name="name">
        {(field) => <field.InputField label={t("name")} required maxLength={120} />}
      </form.AppField>
      <form.AppField name="origin">
        {(field) => (
          <field.InputField
            readOnly={Boolean(editing)}
            label={t("audience")}
            type="url"
            placeholder="https://api.example.org"
            required
          />
        )}
      </form.AppField>
      {editing ? (
        <Button type="button" variant="outline" disabled={disabled} onClick={() => onChangeAudience(editing)}>
          {t("changeAudience")}
        </Button>
      ) : null}
      <form.AppField name="scopes">
        {(field) => <field.TextareaField label={t("permissions")} required placeholder="api:calendar.read" />}
      </form.AppField>
      <p className="text-sm text-muted-foreground">{t("unique")}</p>
      {save.error ? (
        <Alert variant="destructive">
          <AlertDescription>{t(save.error.kind)}</AlertDescription>
          {existing ? (
            <Button type="button" variant="outline" disabled={disabled} onClick={() => onEdit(existing)}>
              {t("editExistingApi")}
            </Button>
          ) : null}
        </Alert>
      ) : null}
      <Button disabled={disabled} type="submit">
        {editing ? t("save") : t("register")}
      </Button>
      {editing ? (
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => onEdit(undefined)}>
          {t("cancelApi")}
        </Button>
      ) : null}
    </form>
  )
}

function findSubmitted(resources: ApiResource[], command: OidcClientCommand | undefined) {
  if (!command || !("identifier" in command)) return undefined
  return resources.find(({ identifier }) => identifier === command.identifier)
}
