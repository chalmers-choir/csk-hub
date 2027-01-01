import { useSelector } from "@tanstack/react-form"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/Form"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Field, FieldGroup, FieldLabel } from "@/shared/ui/base/field"
import { Spinner } from "@/shared/ui/base/spinner"
import { EmailVerification } from "../settings/profile/EmailVerification"
import { DemoSignIn } from "./DemoSignIn"
import { loginSchema } from "./schemas"
import { signInWithIdentifier, signInWithPasskey } from "./service"
import { useSignIn } from "./use-sign-in"

export function LoginForm() {
  const t = useTranslations("Public.login")
  const { submitSignIn, method, error, verificationEmail } = useSignIn()

  const form = useAppForm({
    defaultValues: {
      identifier: "",
      password: "",
      rememberMe: true
    },
    validators: {
      onSubmit: loginSchema
    },
    onSubmit: ({ value }) => submitSignIn("password", () => signInWithIdentifier(value), value.identifier)
  })
  const isFormSubmitting = useSelector(form.store, (state) => state.isSubmitting)
  const isPasswordSubmitting = isFormSubmitting || method === "password"
  const isPasskeySubmitting = method === "passkey"
  const isSubmitting = isFormSubmitting || method !== undefined

  return (
    <form
      id="login-form"
      onSubmit={(e) => {
        e.preventDefault()
        form.handleSubmit()
      }}
      aria-busy={isSubmitting}
      className="flex flex-col gap-4"
    >
      <FieldGroup>
        <form.AppField name="identifier">
          {(field) => (
            <field.InputField label={t("identifier")} placeholder={t("identifier")} autoComplete="username" />
          )}
        </form.AppField>
        <form.AppField name="password">
          {(field) => (
            <field.InputField
              label={t("password")}
              type="password"
              placeholder={t("password")}
              autoComplete="current-password"
            />
          )}
        </form.AppField>
        <form.Field name="rememberMe">
          {(field) => (
            <Field orientation="horizontal">
              <Checkbox
                id={field.name}
                name={field.name}
                checked={field.state.value}
                onCheckedChange={(checked) => field.handleChange(checked)}
              />
              <FieldLabel htmlFor={field.name} className="font-normal">
                {t("rememberMe")}
              </FieldLabel>
            </Field>
          )}
        </form.Field>
      </FieldGroup>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {verificationEmail ? (
        <EmailVerification key={verificationEmail} email={verificationEmail} initialVerified={false} />
      ) : null}
      <Button type="submit" disabled={isSubmitting}>
        {isPasswordSubmitting ? (
          <>
            <Spinner />
            {t("submitting")}
          </>
        ) : (
          t("submit")
        )}
      </Button>
      <div className="relative flex items-center justify-center">
        <span className="absolute inset-x-0 border-t" />
        <span className="relative bg-background px-2 text-muted-foreground text-xs">{t("or")}</span>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={() => submitSignIn("passkey", signInWithPasskey)}
        disabled={isSubmitting}
      >
        {isPasskeySubmitting ? t("passkeyPending") : t("passkey")}
      </Button>
      <Link to="/forgot-password" className="text-center text-sm underline underline-offset-4">
        {t("forgotPassword")}
      </Link>
      {import.meta.env.DEV ? (
        <DemoSignIn
          disabled={isSubmitting}
          onSignIn={(credentials) =>
            void submitSignIn("demo", () => signInWithIdentifier({ ...credentials, rememberMe: true }))
          }
        />
      ) : null}
    </form>
  )
}
