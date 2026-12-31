import { minPasswordLength } from "@csk-hub/shared/shared/schemas"
import { useSelector } from "@tanstack/react-form"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import type z from "zod"
import { authClient } from "@/core/auth/auth-client"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
import { useSubmitOnce } from "@/shared/forms/use-submit-once"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { FieldGroup } from "@/shared/ui/base/field"
import { toast } from "@/shared/ui/base/toast"
import { accountSessionQuery, accountSessionsQuery } from "../../queries"
import { changePasswordSchema } from "./schemas"

export function PasswordSettings() {
  const t = useTranslations("AccountSettings")
  const queryClient = useQueryClient()
  const [message, setMessage] = useState<string | null>(null)

  /** A new password ends every session and starts a new one on this device. */
  function refreshSessions() {
    void queryClient.invalidateQueries({ queryKey: accountSessionQuery.queryKey })
    void queryClient.invalidateQueries({ queryKey: accountSessionsQuery.queryKey })
  }

  async function onSubmit({ value }: { value: z.infer<typeof changePasswordSchema> }) {
    setMessage(null)

    let result: Awaited<ReturnType<typeof authClient.changePassword>>
    try {
      result = await authClient.changePassword({
        currentPassword: value.currentPassword,
        newPassword: value.newPassword,
        revokeOtherSessions: true
      })
    } catch {
      try {
        await authClient.getSession()
      } catch {
        // Refresh the settings' own reads below even if the client refresh fails.
      }
      refreshSessions()
      toast.add({ type: "error", title: t("passwordChangeUnconfirmed") })
      return
    }

    if (result.error) {
      toast.add({ type: "error", title: t("passwordChangeFailed") })
      return
    }

    refreshSessions()
    form.reset()
    setMessage(t("passwordChanged"))
  }

  const form = useAppForm({
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmation: ""
    },
    validators: {
      onSubmit: changePasswordSchema
    },
    onSubmit
  })
  const submitOnce = useSubmitOnce(() => form.handleSubmit())
  const isSubmitting = useSelector(form.store, (state) => state.isSubmitting)

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{t("passwordTitle")}</CardTitle>
        <CardDescription>{t("passwordDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submitOnce} noValidate aria-busy={isSubmitting}>
          <FieldGroup>
            <form.AppField name="currentPassword">
              {(field) => (
                <field.InputField
                  type="password"
                  required
                  label={t("currentPassword")}
                  autoComplete="current-password"
                />
              )}
            </form.AppField>
            <form.AppField name="newPassword">
              {(field) => (
                <field.InputField
                  type="password"
                  required
                  label={t("newPassword")}
                  autoComplete="new-password"
                  minLength={minPasswordLength}
                />
              )}
            </form.AppField>
            <form.AppField name="confirmation">
              {(field) => (
                <field.InputField
                  type="password"
                  required
                  label={t("confirmNewPassword")}
                  autoComplete="new-password"
                  minLength={minPasswordLength}
                />
              )}
            </form.AppField>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? t("changingPassword") : t("changePassword")}
              </Button>
              {message ? (
                <Alert className="py-2">
                  <AlertDescription>{message}</AlertDescription>
                </Alert>
              ) : null}
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}
