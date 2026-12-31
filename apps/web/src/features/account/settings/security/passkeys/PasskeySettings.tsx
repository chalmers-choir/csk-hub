import { useMutation } from "@tanstack/react-query"
import { type SubmitEvent, useState } from "react"
import { authClient } from "@/core/auth/auth-client"
import { useTranslations } from "@/core/i18n/translations"
import type { CommandError } from "@/shared/forms/command-state"
import { InputField } from "@/shared/forms/Fields"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { FieldGroup } from "@/shared/ui/base/field"
import { ConfirmDialog } from "@/shared/ui/ConfirmDialog"
import { changePasskey, type PasskeyChange, type PasskeyError } from "./change-passkey"
import { PasskeyItem } from "./PasskeyItem"

export function PasskeySettings() {
  const t = useTranslations("AccountSettings")
  const passkeys = authClient.useListPasskeys()
  const change = useMutation<void, CommandError<PasskeyError>, PasskeyChange>({ mutationFn: changePasskey })
  const [renamingId, setRenamingId] = useState<string>()
  const [deletingId, setDeletingId] = useState<string>()

  const pending = change.isPending ? change.variables.type : null
  const failure = change.isError ? t(`passkeyErrors.${change.error.kind}`) : undefined
  const isDeleteFailure = change.variables?.type === "delete"
  const isAdded = change.isSuccess && change.variables.type === "add"

  function add(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const name = String(new FormData(form).get("name") ?? "")
    change.mutate({ type: "add", name }, { onSuccess: () => form.reset() })
  }

  function closeDeletion() {
    setDeletingId(undefined)
    change.reset()
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{t("passkeysTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-3" aria-busy={passkeys.isPending}>
          <PasskeyListStatus passkeys={passkeys} />
          {passkeys.data?.map((passkey) => (
            <PasskeyItem
              key={passkey.id}
              passkey={passkey}
              pending={pending}
              isRenaming={renamingId === passkey.id}
              onRenamingChange={(isRenaming) => setRenamingId(isRenaming ? passkey.id : undefined)}
              onRename={(name) =>
                change.mutate({ type: "rename", id: passkey.id, name }, { onSuccess: () => setRenamingId(undefined) })
              }
              onDelete={() => setDeletingId(passkey.id)}
            />
          ))}
        </div>
        <form onSubmit={add}>
          <FieldGroup>
            <InputField
              label={t("newPasskeyName")}
              name="name"
              placeholder={t("passkeyPlaceholder")}
              disabled={pending !== null}
            />
            <Button type="submit" disabled={pending !== null}>
              {pending === "add" ? t("waitingForPasskey") : t("addPasskey")}
            </Button>
          </FieldGroup>
        </form>
        {failure && !isDeleteFailure ? (
          <Alert variant="destructive">
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        ) : null}
        {isAdded ? (
          <Alert>
            <AlertDescription>{t("passkeyAdded")}</AlertDescription>
          </Alert>
        ) : null}
        <ConfirmDialog
          open={deletingId !== undefined}
          onOpenChange={closeDeletion}
          title={t("deletePasskeyTitle")}
          description={t("deletePasskeyDescription")}
          confirmLabel={pending === "delete" ? t("deletingPasskey") : t("deletePasskey")}
          pending={pending === "delete"}
          error={isDeleteFailure ? failure : undefined}
          onConfirm={() => {
            if (deletingId) change.mutate({ type: "delete", id: deletingId }, { onSuccess: closeDeletion })
          }}
        />
      </CardContent>
    </Card>
  )
}

function PasskeyListStatus({ passkeys }: { passkeys: ReturnType<typeof authClient.useListPasskeys> }) {
  const t = useTranslations("AccountSettings")
  if (passkeys.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("loadingPasskeys")}
      </p>
    )

  if (passkeys.error)
    return (
      <div className="flex flex-col items-start gap-2">
        <Alert variant="destructive">
          <AlertDescription>{t("passkeysLoadFailed")}</AlertDescription>
        </Alert>
        <Button type="button" variant="outline" size="sm" onClick={() => void passkeys.refetch()}>
          {t("retryPasskeys")}
        </Button>
      </div>
    )

  if (passkeys.data?.length) return null
  return <p className="text-sm text-muted-foreground">{t("noPasskeys")}</p>
}
