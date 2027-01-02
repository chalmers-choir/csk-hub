import { minPasswordLength } from "@csk-hub/shared/shared/schemas"
import { useSelector } from "@tanstack/react-form"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import type z from "zod"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
import { useSubmitOnce } from "@/shared/forms/use-submit-once"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { FieldGroup } from "@/shared/ui/base/field"
import { passwordResetSchema } from "./schemas"
import { type PasswordResetCompletion, resetPassword } from "./service"

export function PasswordResetForm({
  token,
  initialEmail,
  onSuccess
}: {
  token: string
  initialEmail: string
  onSuccess: (completion: PasswordResetCompletion) => void | Promise<void>
}) {
  const t = useTranslations("Public.passwordReset")
  const [formError, setFormError] = useState<string | null>(null)

  async function submitPasswordReset({ value }: { value: z.infer<typeof passwordResetSchema> }) {
    setFormError(null)
    const result = await resetPassword(token, value.email, value.password)

    if (!result.success) {
      setFormError(t(`errors.${result.kind}`))
      return
    }

    await onSuccess(result)
  }

  const form = useAppForm({
    defaultValues: {
      email: initialEmail,
      password: "",
      confirmPassword: ""
    },
    validators: {
      onSubmit: passwordResetSchema
    },
    onSubmit: submitPasswordReset
  })
  const isSubmitting = useSelector(form.store, (state) => state.isSubmitting)
  const submitOnce = useSubmitOnce(() => form.handleSubmit())

  return (
    <form onSubmit={submitOnce} noValidate aria-busy={isSubmitting} className="flex flex-col gap-4">
      <FieldGroup>
        <form.AppField name="email">
          {(field) => <field.InputField label={t("email")} type="email" autoComplete="email" />}
        </form.AppField>
        <form.AppField name="password">
          {(field) => (
            <field.InputField
              label={t("newPassword")}
              type="password"
              autoComplete="new-password"
              minLength={minPasswordLength}
              description={t("passwordHint", { count: minPasswordLength })}
            />
          )}
        </form.AppField>
        <form.AppField name="confirmPassword">
          {(field) => (
            <field.InputField
              label={t("confirmNewPassword")}
              type="password"
              autoComplete="new-password"
              minLength={minPasswordLength}
            />
          )}
        </form.AppField>
      </FieldGroup>
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? t("updating") : t("updatePassword")}
      </Button>
      <Link to="/login" className="text-center text-sm underline underline-offset-4">
        {t("returnToSignIn")}
      </Link>
    </form>
  )
}
