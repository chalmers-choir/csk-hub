import type { OidcClientCommand } from "@csk-hub/api-client"
import type { UseMutationResult } from "@tanstack/react-query"
import type { SubmitEvent } from "react"
import { useTranslations } from "@/core/i18n/translations"
import type { CommandError } from "@/shared/forms/command-state"
import { InputField } from "@/shared/forms/fields"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Field, FieldLabel } from "@/shared/ui/base/field"
import { Textarea } from "@/shared/ui/base/textarea"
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

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    save.mutate(
      {
        action: editing ? "editResource" : "registerResource",
        name: String(data.get("name")),
        identifier: String(data.get("origin")).trim().replace(/\/$/, ""),
        scopes: String(data.get("scopes")).trim().split(/\s+/)
      },
      {
        onSuccess: () => {
          form.reset()
          onEdit(undefined)
        }
      }
    )
  }

  return (
    <form className="space-y-4 rounded-xl border bg-card p-5" onSubmit={submit}>
      <h2 className="font-heading text-lg font-semibold">{editing ? t("editApi") : t("register")}</h2>
      <InputField name="name" defaultValue={editing?.name} label={t("name")} required maxLength={120} />
      <InputField
        name="origin"
        readOnly={Boolean(editing)}
        defaultValue={editing?.identifier}
        label={t("audience")}
        type="url"
        placeholder="https://api.example.org"
        required
      />
      {editing ? (
        <Button type="button" variant="outline" disabled={disabled} onClick={() => onChangeAudience(editing)}>
          {t("changeAudience")}
        </Button>
      ) : null}
      <Field>
        <FieldLabel htmlFor="api-scopes">{t("permissions")}</FieldLabel>
        <Textarea
          name="scopes"
          id="api-scopes"
          defaultValue={editing?.scopes.join("\n")}
          required
          placeholder="api:calendar.read"
        />
      </Field>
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
