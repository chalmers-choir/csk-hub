import type { OidcClient, OidcClientCommand, OidcClientUpdate } from "@csk-hub/api-client"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Input } from "@/shared/ui/base/input"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { updateOidcClientMutation } from "../mutations"
import type { ApiResource } from "../queries"
import { ClientCard } from "./ClientCard"
import { ClientFormDialog } from "./ClientFormDialog"
import { CredentialsDialog } from "./CredentialsDialog"

type OpenDialog = { kind: "create" } | { kind: "edit" | "rotate" | "delete"; client: OidcClient }

export function ClientList({ clients, resources }: { clients: OidcClient[]; resources: ApiResource[] }) {
  const t = useTranslations("OidcClients")
  const [search, setSearch] = useState("")
  const [dialog, setDialog] = useState<OpenDialog>()
  const [credentials, setCredentials] = useState<OidcClientUpdate["credentials"]>()
  const update = useMutation(updateOidcClientMutation)

  const pending = update.isPending
  const error = update.error ? t(update.error.kind) : null
  const visible = clients.filter((client) => matchesSearch(client, search))

  function show(next: OpenDialog) {
    update.reset()
    setDialog(next)
  }

  function closeDialog() {
    update.reset()
    setDialog(undefined)
  }

  /** A command that issues new credentials hands them over once, so they replace the dialog that ran it. */
  function run(command: OidcClientCommand) {
    update.mutate(command, {
      onSuccess: (issued) => {
        setDialog(undefined)
        setCredentials(issued)
      }
    })
  }

  return (
    <div className="flex flex-col gap-4" aria-busy={pending}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Input
          className="min-w-0 flex-1"
          type="search"
          value={search}
          placeholder={t("search")}
          aria-label={t("search")}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button onClick={() => show({ kind: "create" })} disabled={pending}>
          {t("create")}
        </Button>
      </div>
      {error && !dialog ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {visible.length === 0 ? <p>{t("empty")}</p> : null}
      {visible.map((client) => (
        <ClientCard
          key={client.id}
          client={client}
          disabled={pending}
          onEdit={() => show({ kind: "edit", client })}
          onRotate={() => show({ kind: "rotate", client })}
          onDelete={() => show({ kind: "delete", client })}
          onToggle={() => run({ action: "disable", clientId: client.id, disabled: !client.disabled })}
        />
      ))}

      <ClientFormDialog
        open={dialog?.kind === "create" || dialog?.kind === "edit"}
        client={dialog?.kind === "edit" ? dialog.client : undefined}
        resources={resources}
        pending={pending}
        error={error}
        onClose={closeDialog}
        onSubmit={(details) =>
          run(
            dialog?.kind === "edit"
              ? { action: "edit", clientId: dialog.client.id, ...details }
              : { action: "create", ...details }
          )
        }
      />
      <ConfirmDialog
        open={dialog?.kind === "rotate"}
        onOpenChange={closeDialog}
        title={t("rotate")}
        description={t("rotateWarning")}
        confirmLabel={t("rotate")}
        tone="default"
        pending={pending}
        error={error}
        onConfirm={() => {
          if (dialog?.kind === "rotate") run({ action: "rotate", clientId: dialog.client.id })
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        onOpenChange={closeDialog}
        title={t("delete")}
        description={t("deleteWarning", { name: dialog?.kind === "delete" ? dialog.client.name : "" })}
        confirmLabel={t("delete")}
        pending={pending}
        error={error}
        onConfirm={() => {
          if (dialog?.kind === "delete") run({ action: "delete", clientId: dialog.client.id })
        }}
      />
      <CredentialsDialog credentials={credentials} onClose={() => setCredentials(undefined)} />
    </div>
  )
}

function matchesSearch(client: OidcClient, search: string) {
  const searchable = [
    client.name,
    client.id,
    ...client.clientCredentialsScopes,
    ...client.scopes,
    ...client.redirectUrls
  ]
  return searchable.join(" ").toLowerCase().includes(search.trim().toLowerCase())
}
