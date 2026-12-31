import { useSelector } from "@tanstack/react-form"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import type z from "zod"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/form"
import { useSubmitOnce } from "@/shared/forms/use-submit-once"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Spinner } from "@/shared/ui/base/spinner"
import { passwordResetRequestSchema } from "./schemas"
import { requestPasswordReset } from "./service"

export function PasswordResetRequestForm({
  onSuccess,
  initialEmail = ""
}: {
  onSuccess: () => void
  initialEmail?: string
}) {
  const t = useTranslations("Public.passwordReset")
  const [formError, setFormError] = useState<string | null>(null)

  async function requestPasswordResetLink({ value }: { value: z.infer<typeof passwordResetRequestSchema> }) {
    setFormError(null)

    const result = await requestPasswordReset(value.email)

    if (!result.success) {
      setFormError(t(`errors.${result.kind}`))
      return
    }

    onSuccess()
  }

  const form = useAppForm({
    defaultValues: {
      email: initialEmail
    },
    validators: {
      onSubmit: passwordResetRequestSchema
    },
    onSubmit: requestPasswordResetLink
  })
  const isSubmitting = useSelector(form.store, (state) => state.isSubmitting)
  const submitOnce = useSubmitOnce(() => form.handleSubmit())

  return (
    <form onSubmit={submitOnce} noValidate aria-busy={isSubmitting} className="flex flex-col gap-4">
      <form.AppField name="email">
        {(field) => <field.InputField label={t("email")} type="email" autoComplete="email" />}
      </form.AppField>
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Spinner />
            {t("sending")}
          </>
        ) : (
          t("sendLink")
        )}
      </Button>
      <Link to="/login" className="text-center text-sm underline underline-offset-4">
        {t("returnToSignIn")}
      </Link>
    </form>
  )
}
