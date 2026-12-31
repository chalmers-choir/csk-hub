import { getAuthenticatorName } from "@better-auth/passkey"
import { type SubmitEvent, useState } from "react"
import type { authClient } from "@/core/auth/auth-client"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Input } from "@/shared/ui/base/input"
import type { PasskeyChange } from "./change-passkey"

type Passkey = NonNullable<ReturnType<typeof authClient.useListPasskeys>["data"]>[number]

export function PasskeyItem({
  passkey,
  pending,
  onRename,
  onDelete
}: {
  passkey: Passkey
  /** The change underway on any passkey: only one runs at a time. */
  pending: PasskeyChange["type"] | null
  onRename: (name: string, onRenamed: () => void) => void
  onDelete: () => void
}) {
  const t = useTranslations("AccountSettings")
  const common = useTranslations("Common")
  const format = useFormatter()
  const [isRenaming, setIsRenaming] = useState(false)
  const isBusy = pending !== null

  function rename(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get("name") ?? "")
    onRename(name, () => setIsRenaming(false))
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3">
      {isRenaming ? (
        <form onSubmit={rename} className="flex w-full flex-wrap gap-2">
          <Input
            name="name"
            defaultValue={passkey.name ?? ""}
            aria-label={t("passkeyName")}
            autoFocus
            required
            disabled={isBusy}
          />
          <Button type="submit" size="sm" disabled={isBusy}>
            {pending === "rename" ? t("saving") : common("save")}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={isBusy} onClick={() => setIsRenaming(false)}>
            {common("cancel")}
          </Button>
        </form>
      ) : (
        <>
          <div>
            <p className="font-medium">{passkey.name || getAuthenticatorName(passkey.aaguid) || t("passkey")}</p>
            <p className="text-sm text-muted-foreground">
              {t("added", {
                date: passkey.createdAt ? format.dateTime(passkey.createdAt, { dateStyle: "medium" }) : t("recently")
              })}
            </p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsRenaming(true)} disabled={isBusy}>
              {t("rename")}
            </Button>
            <Button type="button" variant="destructive" size="sm" onClick={onDelete} disabled={isBusy}>
              {common("delete")}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
