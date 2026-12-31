import type { OidcClient, OidcClientCommand, OidcClientUpdate } from "@csk-hub/api-client"
import { type ClaimGroupId, claimGroups, standardLoginScopes } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { useSelector } from "@tanstack/react-form"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { InputField } from "@/shared/forms/fields"
import { useAppForm } from "@/shared/forms/form"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from "@/shared/ui/base/alert-dialog"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/shared/ui/base/field"
import { Textarea } from "@/shared/ui/base/textarea"
import type { OidcClientError } from "./errors"
import { updateOidcClientMutation } from "./mutations"

type ClientDetails = {
  name: string
  signIn: boolean
  redirectUrls: string[]
  scopes: string[]
  claimGroups: ClaimGroupId[]
  clientCredentialsScopes: string[]
}

type Resource = { id: string; name: string; identifier: string; scopes: string[]; disabled: boolean }
export function OidcClients({ clients, resources }: { clients: OidcClient[]; resources: Resource[] }) {
  const [editing, setEditing] = useState<Resource>()
  const [changingOrigin, setChangingOrigin] = useState<Resource>()
  const [registry, setRegistry] = useState(false)
  const [search, setSearch] = useState("")
  const visible = clients.filter((client) =>
    [client.name, client.id, ...client.clientCredentialsScopes, ...client.scopes, ...client.redirectUrls]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  )

  const t = useTranslations("OidcClients")
  const update = useMutation(updateOidcClientMutation)
  const pending = update.isPending
  const [error, setError] = useState<OidcClientError | null>(null)
  const [resourceError, setResourceError] = useState<{ kind: OidcClientError; identifier: string }>()
  const alreadyRegistered =
    resourceError?.kind === "resourceAlreadyRegistered"
      ? resources.find((resource) => resource.identifier === resourceError.identifier)
      : undefined
  const [editor, setEditor] = useState<OidcClient | "create">()
  const [rotation, setRotation] = useState<OidcClient>()
  const [deletion, setDeletion] = useState<OidcClient>()
  const [credentials, setCredentials] = useState<OidcClientUpdate["credentials"]>()

  function editResource(resource: Resource) {
    setEditing(resource)
    setError(null)
    setResourceError(undefined)
  }

  function run(command: OidcClientCommand) {
    setError(null)
    update.mutate(command, {
      onSuccess: (credentials) => {
        setEditor(undefined)
        setRotation(undefined)
        setDeletion(undefined)
        setCredentials(credentials)
      },
      onError: (error) => setError(error.kind)
    })
  }

  function submit(details: ClientDetails) {
    if (!details.signIn && details.clientCredentialsScopes.length === 0) {
      setError("accessRequired")
      return
    }
    run(
      typeof editor === "object"
        ? { action: "edit", clientId: editor.id, ...details }
        : { action: "create", ...details }
    )
  }

  return (
    <div className="flex flex-col gap-4" aria-busy={pending}>
      <div className="flex gap-1 border-b pb-3">
        <Button
          variant={registry ? "ghost" : "default"}
          aria-pressed={!registry}
          onClick={() => {
            setRegistry(false)
            setError(null)
            setResourceError(undefined)
          }}
        >
          {t("applications")} <span className="tabular-nums">{clients.length}</span>
        </Button>
        <Button
          variant={registry ? "default" : "ghost"}
          aria-pressed={registry}
          onClick={() => {
            setRegistry(true)
            setError(null)
            setResourceError(undefined)
          }}
        >
          {t("registry")} <span className="tabular-nums">{resources.length}</span>
        </Button>
      </div>
      {registry ? (
        <div className="grid items-start gap-6 md:grid-cols-[1fr_20rem]">
          <div className="min-w-0 divide-y">
            {!resources.length && <p>{t("noResources")}</p>}
            {resources.map((resource) => (
              <section className="space-y-2 py-4" key={resource.id}>
                <div className="flex items-center justify-between gap-3">
                  <h2 className="mr-auto font-heading text-lg font-semibold">{resource.name}</h2>
                  <Button variant="outline" disabled={pending} onClick={() => editResource(resource)}>
                    {t("editApi")}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={pending}
                    onClick={() =>
                      run({ action: "toggleResource", identifier: resource.identifier, disabled: !resource.disabled })
                    }
                  >
                    {resource.disabled ? t("enable") : t("disable")}
                  </Button>
                </div>
                <code className="block break-all text-sm text-muted-foreground">{resource.identifier}</code>
                {resource.scopes.map((scope) => (
                  <div
                    key={scope}
                    className="flex flex-wrap justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm"
                  >
                    <code className="break-all">{scope}</code>
                    <span>
                      {t("applications")}{" "}
                      {
                        clients.filter(
                          (client) => client.clientCredentialsScopes.includes(scope) || client.scopes.includes(scope)
                        ).length
                      }
                    </span>
                  </div>
                ))}
              </section>
            ))}
          </div>
          <form
            key={editing?.identifier ?? "new"}
            className="space-y-4 rounded-xl border bg-card p-5"
            onSubmit={(event) => {
              event.preventDefault()
              const form = event.currentTarget
              const data = new FormData(form)
              const identifier = String(data.get("origin")).trim().replace(/\/$/, "")
              setError(null)
              setResourceError(undefined)
              update.mutate(
                {
                  action: editing ? "editResource" : "registerResource",
                  name: String(data.get("name")),
                  identifier,
                  scopes: String(data.get("scopes")).trim().split(/\s+/)
                },
                {
                  onSuccess: () => {
                    form.reset()
                    setEditing(undefined)
                  },
                  onError: (error) => setResourceError({ kind: error.kind, identifier })
                }
              )
            }}
          >
            <h2 className="font-heading text-lg font-semibold">{editing ? t("editApi") : t("register")}</h2>
            <InputField name="name" defaultValue={editing?.name} label={t("name")} required maxLength={120} />
            <InputField
              name="origin"
              readOnly={!!editing}
              defaultValue={editing?.identifier}
              label={t("audience")}
              type="url"
              placeholder="https://api.example.org"
              required
            />
            {editing && (
              <Button type="button" variant="outline" disabled={pending} onClick={() => setChangingOrigin(editing)}>
                {t("changeAudience")}
              </Button>
            )}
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
            {resourceError && (
              <Alert variant="destructive">
                <AlertDescription>{t(resourceError.kind)}</AlertDescription>
                {alreadyRegistered && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => editResource(alreadyRegistered)}
                  >
                    {t("editExistingApi")}
                  </Button>
                )}
              </Alert>
            )}
            <Button disabled={pending} type="submit">
              {editing ? t("save") : t("register")}
            </Button>
            {editing && (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  setEditing(undefined)
                  setResourceError(undefined)
                }}
              >
                {t("cancelApi")}
              </Button>
            )}
          </form>
        </div>
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <input
            className="h-10 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm"
            type="search"
            value={search}
            placeholder={t("search")}
            aria-label={t("search")}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Button
            className="self-start"
            onClick={() => {
              setError(null)
              setEditor("create")
            }}
            disabled={pending}
          >
            {t("create")}
          </Button>
        </div>
      )}
      {error && !editor && !rotation && !deletion && (
        <Alert variant="destructive">
          <AlertDescription>{t(error)}</AlertDescription>
        </Alert>
      )}
      {!registry && visible.length === 0 && <p>{t("empty")}</p>}
      {!registry &&
        visible.map((client) => (
          <Card key={client.id} className="gap-3 shadow-none">
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>{client.name}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{client.signIn ? t("login") : t("service")}</Badge>
                  <Badge variant={client.disabled ? "destructive" : "outline"}>
                    {client.disabled ? t("disabled") : t("enabled")}
                  </Badge>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2 text-sm empty:hidden">
                {[...client.clientCredentialsScopes, ...client.scopes.filter((scope) => scope.startsWith("user:"))].map(
                  (scope) => (
                    <code key={scope} className="break-all rounded bg-muted px-2 py-1 text-xs">
                      {scope}
                    </code>
                  )
                )}
              </div>
              <code className="break-all text-sm">{client.id}</code>
              {client.signIn &&
                client.redirectUrls.map((url) => (
                  <p key={url} className="break-all text-sm text-muted-foreground">
                    {url}
                  </p>
                ))}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setError(null)
                    setEditor(client)
                  }}
                >
                  {t("edit")}
                </Button>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() => {
                    setError(null)
                    setRotation(client)
                  }}
                >
                  {t("rotate")}
                </Button>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() => run({ action: "disable", clientId: client.id, disabled: !client.disabled })}
                >
                  {client.disabled ? t("enable") : t("disable")}
                </Button>
                {client.disabled && (
                  <Button
                    variant="destructive"
                    disabled={pending}
                    onClick={() => {
                      setError(null)
                      setDeletion(client)
                    }}
                  >
                    {t("delete")}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      {changingOrigin && (
        <ResourceOriginDialog
          resource={changingOrigin}
          onClose={() => setChangingOrigin(undefined)}
          onSuccess={() => {
            setChangingOrigin(undefined)
            setEditing(undefined)
            setResourceError(undefined)
          }}
        />
      )}
      <Dialog
        open={editor !== undefined}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setEditor(undefined)
            setError(null)
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editor === "create" ? t("create") : t("edit")}</DialogTitle>
            {typeof editor === "object" && (
              <Badge variant={editor.disabled ? "destructive" : "outline"}>
                {editor.disabled ? t("disabled") : t("enabled")}
              </Badge>
            )}
          </DialogHeader>
          <ClientForm
            resources={resources}
            key={typeof editor === "object" ? editor.id : "create"}
            client={typeof editor === "object" ? editor : undefined}
            error={error}
            pending={pending}
            onSubmit={submit}
          />
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!rotation}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setRotation(undefined)
            setError(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("rotate")}</DialogTitle>
          </DialogHeader>
          <p>{t("rotateWarning")}</p>
          {error && <p role="alert">{t(error)}</p>}
          <Button disabled={pending} onClick={() => rotation && run({ action: "rotate", clientId: rotation.id })}>
            {t("rotate")}
          </Button>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!deletion}
        onOpenChange={(open) => {
          if (!open && !pending) {
            setDeletion(undefined)
            setError(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("delete")}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteWarning", { name: deletion?.name ?? "" })}</AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{t(error)}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{t("cancelApi")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={() => deletion && run({ action: "delete", clientId: deletion.id })}
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog
        open={!!credentials}
        onOpenChange={(open) => {
          if (!open) setCredentials(undefined)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("credentials")}</DialogTitle>
          </DialogHeader>
          <p>{t("secretWarning")}</p>
          <InputField label={t("clientId")} value={credentials?.clientId ?? ""} readOnly />
          {credentials?.secret && <ClientSecret secret={credentials.secret} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ResourceOriginDialog({
  resource,
  onClose,
  onSuccess
}: {
  resource: Resource
  onClose: () => void
  onSuccess: () => void
}) {
  const t = useTranslations("OidcClients")
  const update = useMutation(updateOidcClientMutation)
  const form = useAppForm({
    defaultValues: { resourceId: resource.id, identifier: resource.identifier, newIdentifier: resource.identifier },
    listeners: { onChange: () => update.reset() },
    onSubmit: ({ value }) => {
      update.mutate(
        { ...value, action: "changeResourceOrigin", newIdentifier: value.newIdentifier.trim() },
        { onSuccess }
      )
    }
  })
  const newIdentifier = useSelector(form.store, (state) => state.values.newIdentifier)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !update.isPending) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("changeAudience")}</DialogTitle>
        </DialogHeader>
        <p>{resource.name}</p>
        <code className="break-all text-muted-foreground">{resource.identifier}</code>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!update.isPending) void form.handleSubmit()
          }}
        >
          <form.AppField name="newIdentifier">
            {(field) => (
              <field.InputField
                label={t("newAudience")}
                type="url"
                required
                maxLength={512}
                disabled={update.isPending}
              />
            )}
          </form.AppField>
          <Alert>
            <AlertDescription>{t("changeAudienceWarning")}</AlertDescription>
          </Alert>
          {update.error && (
            <Alert variant="destructive">
              <AlertDescription>{t(update.error.kind)}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={update.isPending || newIdentifier.trim() === resource.identifier} type="submit">
              {t("confirmAudienceChange")}
            </Button>
            <Button type="button" variant="outline" disabled={update.isPending} onClick={onClose}>
              {t("cancelApi")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ClientForm({
  resources,
  client,
  error,
  pending,
  onSubmit
}: {
  resources: Resource[]
  client?: OidcClient
  error: OidcClientError | null
  pending: boolean
  onSubmit: (details: ClientDetails) => void
}) {
  const t = useTranslations("OidcClients")
  const [mode, setMode] = useState<"login" | "service">(client && !client.signIn ? "service" : "login")
  const signIn = mode !== "service"
  const [redirectUrls, setRedirectUrls] = useState(client ? client.redirectUrls.join("\n") : "")
  const [loginScopes, setLoginScopes] = useState<string[]>(client ? client.scopes : [...standardLoginScopes])
  const [enabledClaimGroups, setEnabledClaimGroups] = useState<ClaimGroupId[]>(client ? client.claimGroups : [])
  const [grantedApiScopes, setGrantedApiScopes] = useState<string[]>(client ? client.clientCredentialsScopes : [])

  const userScopes = resources.flatMap((resource) => resource.scopes.filter((scope) => scope.startsWith("user:")))

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit({
          name: String(new FormData(event.currentTarget).get("name")),
          signIn,
          redirectUrls: signIn
            ? redirectUrls
                .split(/\r?\n/)
                .map((url) => url.trim())
                .filter(Boolean)
            : [],
          scopes: signIn ? loginScopes : [],
          claimGroups: signIn ? enabledClaimGroups : [],
          clientCredentialsScopes: mode === "login" ? [] : grantedApiScopes
        })
      }}
    >
      <InputField name="name" label={t("name")} required maxLength={200} defaultValue={client ? client.name : ""} />
      <FieldSet className="gap-3">
        {client ? (
          <FieldLegend variant="label">{t(mode)}</FieldLegend>
        ) : (
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            {(["login", "service"] as const).map((value) => (
              <button
                key={value}
                className="rounded-md px-2 py-2 text-sm font-medium text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
              >
                {t(value)}
              </button>
            ))}
          </div>
        )}
        {signIn && (
          <div className="flex flex-col gap-4 border-l pl-4">
            <Field>
              <FieldLabel htmlFor="redirectUrls">{t("redirectUrls")}</FieldLabel>
              <Textarea
                id="redirectUrls"
                required
                value={redirectUrls}
                onChange={(event) => setRedirectUrls(event.target.value)}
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
                  checked={loginScopes.includes(scope)}
                  onChange={(on) => setLoginScopes(toggle(loginScopes, scope, on))}
                />
              ))}
              {claimGroups.map((group) => (
                <ScopeOption
                  key={group.id}
                  id={`oidc-claim-${group.id}`}
                  label={t(`claimGroups.${group.id}.title`)}
                  description={t(`claimGroups.${group.id}.description`)}
                  code={group.id}
                  checked={enabledClaimGroups.includes(group.id)}
                  onChange={(on) => setEnabledClaimGroups(toggle(enabledClaimGroups, group.id, on))}
                />
              ))}
            </FieldSet>
            <FieldSet className="gap-3">
              <FieldLegend variant="label">{t("resourcesOnBehalf")}</FieldLegend>
              {userScopes.length === 0 && <p className="text-sm text-muted-foreground">{t("noResources")}</p>}
              {userScopes.map((scope) => (
                <ScopeOption
                  key={scope}
                  id={`oidc-scope-${scope}`}
                  label={resources.find((resource) => resource.scopes.includes(scope))?.name ?? scope}
                  code={scope}
                  checked={loginScopes.includes(scope)}
                  onChange={(on) => setLoginScopes(toggle(loginScopes, scope, on))}
                />
              ))}
            </FieldSet>
          </div>
        )}
      </FieldSet>
      {mode !== "login" && (
        <FieldSet className="gap-3">
          <FieldLegend variant="label">{t("apiResources")}</FieldLegend>
          <p className="text-sm text-muted-foreground">{t("apiWarning")}</p>
          {!resources.length && <p>{t("noResources")}</p>}
          {resources.map((resource) => (
            <div key={resource.identifier} className="space-y-3 rounded-lg border p-3">
              <p className="font-medium">
                {resource.name} {resource.disabled && t("disabled")}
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
                    checked={grantedApiScopes.includes(scope)}
                    onChange={(on) => setGrantedApiScopes(toggle(grantedApiScopes, scope, on))}
                  />
                ))}
            </div>
          ))}
        </FieldSet>
      )}
      {error && <p role="alert">{t(error)}</p>}
      <Button type="submit" disabled={pending || (mode !== "login" && !grantedApiScopes.length)}>
        {t("save")}
      </Button>
    </form>
  )
}

function ScopeOption({
  id,
  label,
  description,
  code,
  checked,
  onChange
}: {
  id: string
  label: string
  description?: string
  code: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <FieldLabel htmlFor={id}>
        <span>
          {label} <code className="text-xs text-muted-foreground">{code}</code>
        </span>
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </FieldLabel>
    </Field>
  )
}

function toggle<T extends string>(list: readonly T[], value: T, on: boolean): T[] {
  return on ? [...list.filter((item) => item !== value), value] : list.filter((item) => item !== value)
}

function ClientSecret({ secret }: { secret: string }) {
  const t = useTranslations("OidcClients")
  const [feedback, setFeedback] = useState<"copied" | "copyFailed">()

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(secret)
      setFeedback("copied")
    } catch {
      setFeedback("copyFailed")
    }
  }

  return (
    <>
      <InputField label={t("secret")} value={secret} readOnly autoComplete="off" />
      <Button onClick={copySecret}>{t("copy")}</Button>
      {feedback && <p role={feedback === "copyFailed" ? "alert" : "status"}>{t(feedback)}</p>}
    </>
  )
}
