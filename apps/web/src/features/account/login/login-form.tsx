import { useForm, useSelector } from "@tanstack/react-form"
import { getRouteApi, Link, useLocation, useNavigate } from "@tanstack/react-router"
import { useRef, useState } from "react"
import type z from "zod"
import { withOAuthQuery } from "@/core/auth/oauth/continuation"
import { useSessionChanged } from "@/core/auth/session-sync"
import { useTranslations } from "@/core/i18n/translations"
import { getPostLoginPath, twoFactorPath } from "@/core/navigation/navigation-utils"
import { InputField } from "@/shared/forms/fields"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Field, FieldGroup, FieldLabel } from "@/shared/ui/base/field"
import { Spinner } from "@/shared/ui/base/spinner"
import { EmailVerification } from "../settings/profile/email-verification"
import { DemoSignIn } from "./DemoSignIn"
import { loginSchema } from "./schemas"
import { type LoginResult, signInWithIdentifier, signInWithPasskey } from "./service"

const loginRoute = getRouteApi("/_public/_sign-in/login")

type SignInMethod = "password" | "passkey" | "demo"

export function LoginForm() {
  const t = useTranslations("Public.login")
  const sessionChanged = useSessionChanged()
  const navigate = useNavigate()
  const { returnTo } = loginRoute.useSearch()
  const oauthQuery = useLocation({ select: (location) => location.searchStr })
  const [verificationEmail, setVerificationEmail] = useState<string>()
  const [formError, setFormError] = useState<string | null>(null)
  const [signInMethod, setSignInMethod] = useState<SignInMethod>()
  const signInInProgress = useRef(false)

  async function submitSignIn(method: SignInMethod, signIn: () => Promise<LoginResult>, identifier?: string) {
    if (signInInProgress.current) return
    signInInProgress.current = true
    setSignInMethod(method)
    setFormError(null)
    setVerificationEmail(undefined)

    const result = await signIn()
    if (result.success) {
      if (!result.redirecting) void sessionChanged(getPostLoginPath(result.role, returnTo))
    } else if ("requiresTwoFactor" in result) {
      // The signed OAuth request travels as it is, so this navigation takes a whole address.
      void navigate({ href: withOAuthQuery(twoFactorPath(result.methods, returnTo), oauthQuery), replace: true })
    } else {
      if (result.error === "emailNotVerified" && identifier?.includes("@")) {
        setVerificationEmail(identifier.trim().toLowerCase())
      }
      const accountMissing = method === "demo" && result.error === "invalidCredentials"
      setFormError(accountMissing ? t("demo.missing") : t(`errors.${result.error}`))
      signInInProgress.current = false
      setSignInMethod(undefined)
    }
  }

  async function onSubmit({ value }: { value: z.infer<typeof loginSchema> }) {
    await submitSignIn("password", () => signInWithIdentifier(value), value.identifier)
  }

  const form = useForm({
    defaultValues: {
      identifier: "",
      password: "",
      rememberMe: true
    },
    validators: {
      onSubmit: loginSchema
    },
    onSubmit
  })
  const isFormSubmitting = useSelector(form.store, (state) => state.isSubmitting)
  const isPasswordSubmitting = isFormSubmitting || signInMethod === "password"
  const isPasskeySubmitting = signInMethod === "passkey"
  const isSubmitting = isFormSubmitting || signInMethod !== undefined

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
        <form.Field name="identifier">
          {(field) => {
            const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <InputField
                label={t("identifier")}
                name={field.name}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder={t("identifier")}
                autoComplete="username"
                invalid={isInvalid}
                errors={isInvalid ? field.state.meta.errors : undefined}
              />
            )
          }}
        </form.Field>
        <form.Field name="password">
          {(field) => {
            const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid
            return (
              <InputField
                label={t("password")}
                name={field.name}
                type="password"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder={t("password")}
                autoComplete="current-password"
                invalid={isInvalid}
                errors={isInvalid ? field.state.meta.errors : undefined}
              />
            )
          }}
        </form.Field>
        <form.Field name="rememberMe">
          {(field) => {
            return (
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
            )
          }}
        </form.Field>
      </FieldGroup>
      {formError && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      {verificationEmail && (
        <EmailVerification key={verificationEmail} email={verificationEmail} initialVerified={false} />
      )}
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
      {import.meta.env.DEV && (
        <DemoSignIn
          disabled={isSubmitting}
          onSignIn={(credentials) =>
            void submitSignIn("demo", () => signInWithIdentifier({ ...credentials, rememberMe: true }))
          }
        />
      )}
    </form>
  )
}
