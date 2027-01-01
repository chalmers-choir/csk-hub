import type { OidcClient } from "@csk-hub/api-client"
import { type ClaimGroupId, standardLoginScopes } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { type SubmitEvent, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { InputField } from "@/shared/forms/Fields"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { FieldError, FieldLegend, FieldSet } from "@/shared/ui/base/field"
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/base/toggle-group"
import type { ApiResource } from "../queries"
import { ClientStatus } from "./ClientStatus"
import { LoginAccessFields } from "./LoginAccessFields"
import { ServiceAccessFields } from "./ServiceAccessFields"

export type ClientDetails = {
  name: string
  signIn: boolean
  redirectUrls: string[]
  scopes: string[]
  claimGroups: ClaimGroupId[]
  clientCredentialsScopes: string[]
}

type ClientFormProps = {
  /** The client to edit; without one, the form creates a new client. */
  client?: OidcClient
  resources: ApiResource[]
  pending: boolean
  error: string | null
  onSubmit: (details: ClientDetails) => void
}

export function ClientFormDialog({ open, onClose, ...form }: ClientFormProps & { open: boolean; onClose: () => void }) {
  const t = useTranslations("OidcClients")
  const { client, pending } = form
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) onClose()
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{client ? t("edit") : t("create")}</DialogTitle>
          {client ? <ClientStatus client={client} /> : null}
        </DialogHeader>
        <ClientForm key={client?.id ?? "create"} {...form} />
      </DialogContent>
    </Dialog>
  )
}

/** A client either signs members in or acts on its own. The choice is made when it is created and can't change. */
function ClientForm({ client, resources, pending, error, onSubmit }: ClientFormProps) {
  const t = useTranslations("OidcClients")
  const [name, setName] = useState(client?.name ?? "")
  const [signIn, setSignIn] = useState(client?.signIn ?? true)
  const [redirectUrls, setRedirectUrls] = useState(client?.redirectUrls.join("\n") ?? "")
  const [loginScopes, setLoginScopes] = useState<string[]>(client?.scopes ?? [...standardLoginScopes])
  const [claimGroups, setClaimGroups] = useState<ClaimGroupId[]>(client?.claimGroups ?? [])
  const [apiScopes, setApiScopes] = useState<string[]>(client?.clientCredentialsScopes ?? [])

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (signIn) {
      onSubmit({
        name,
        signIn,
        redirectUrls: nonEmptyLines(redirectUrls),
        scopes: loginScopes,
        claimGroups,
        clientCredentialsScopes: []
      })
    } else {
      onSubmit({ name, signIn, redirectUrls: [], scopes: [], claimGroups: [], clientCredentialsScopes: apiScopes })
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <InputField
        name="name"
        label={t("name")}
        required
        maxLength={200}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <FieldSet className="gap-3">
        {client ? (
          <FieldLegend variant="label">{signIn ? t("login") : t("service")}</FieldLegend>
        ) : (
          <ToggleGroup
            variant="outline"
            spacing={0}
            value={[signIn ? "login" : "service"]}
            onValueChange={([type]) => {
              if (type) setSignIn(type === "login")
            }}
          >
            <ToggleGroupItem value="login">{t("login")}</ToggleGroupItem>
            <ToggleGroupItem value="service">{t("service")}</ToggleGroupItem>
          </ToggleGroup>
        )}
        {signIn ? (
          <LoginAccessFields
            resources={resources}
            redirectUrls={redirectUrls}
            onRedirectUrlsChange={setRedirectUrls}
            scopes={loginScopes}
            onScopesChange={setLoginScopes}
            enabledClaimGroups={claimGroups}
            onClaimGroupsChange={setClaimGroups}
          />
        ) : null}
      </FieldSet>
      {signIn ? null : <ServiceAccessFields resources={resources} scopes={apiScopes} onScopesChange={setApiScopes} />}
      <FieldError>{error}</FieldError>
      <Button type="submit" disabled={pending || (!signIn && apiScopes.length === 0)}>
        {t("save")}
      </Button>
    </form>
  )
}

function nonEmptyLines(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}
