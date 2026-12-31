import type { OidcClient } from "@csk-hub/api-client"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { updateOidcClientMutation } from "../mutations"
import type { ApiResource } from "../queries"
import { ApiResourceForm } from "./ApiResourceForm"
import { ApiResourceSummary } from "./ApiResourceSummary"
import { ChangeAudienceDialog } from "./ChangeAudienceDialog"

/** The APIs that clients can be given access to, beside the form that registers or edits one. */
export function ApiRegistry({ clients, resources }: { clients: OidcClient[]; resources: ApiResource[] }) {
  const t = useTranslations("OidcClients")
  const [editing, setEditing] = useState<ApiResource>()
  const [changingAudience, setChangingAudience] = useState<ApiResource>()
  const toggle = useMutation(updateOidcClientMutation)
  const save = useMutation(updateOidcClientMutation)
  const pending = toggle.isPending || save.isPending

  function edit(resource: ApiResource | undefined) {
    toggle.reset()
    save.reset()
    setEditing(resource)
  }

  return (
    <div className="flex flex-col gap-4" aria-busy={pending}>
      <div className="grid items-start gap-6 md:grid-cols-[1fr_20rem]">
        <div className="min-w-0 divide-y">
          {resources.length === 0 ? <p>{t("noResources")}</p> : null}
          {resources.map((resource) => (
            <ApiResourceSummary
              key={resource.id}
              resource={resource}
              clients={clients}
              disabled={pending}
              onEdit={() => edit(resource)}
              onToggle={() =>
                toggle.mutate({
                  action: "toggleResource",
                  identifier: resource.identifier,
                  disabled: !resource.disabled
                })
              }
            />
          ))}
        </div>
        <ApiResourceForm
          key={editing?.identifier ?? "new"}
          editing={editing}
          resources={resources}
          save={save}
          disabled={pending}
          onEdit={edit}
          onChangeAudience={setChangingAudience}
        />
      </div>
      {toggle.error ? (
        <Alert variant="destructive">
          <AlertDescription>{t(toggle.error.kind)}</AlertDescription>
        </Alert>
      ) : null}
      {changingAudience ? (
        <ChangeAudienceDialog
          resource={changingAudience}
          onClose={() => setChangingAudience(undefined)}
          onSuccess={() => {
            setChangingAudience(undefined)
            edit(undefined)
          }}
        />
      ) : null}
    </div>
  )
}
