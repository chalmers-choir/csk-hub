import { useSelector } from "@tanstack/react-form"
import { useMutation } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { updateOidcClientMutation } from "../mutations"
import type { ApiResource } from "../queries"

/** Corrects the address an API is known by. Grants that clients already have follow it to the new one. */
export function ChangeAudienceDialog({
  resource,
  onClose,
  onSuccess
}: {
  resource: ApiResource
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
          {update.error ? (
            <Alert variant="destructive">
              <AlertDescription>{t(update.error.kind)}</AlertDescription>
            </Alert>
          ) : null}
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
