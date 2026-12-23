import { useTranslations } from "@/core/i18n/translations"
import { ActivationFailed, ActivationForm } from "@/features/account/activation"
import { LoginForm } from "@/features/account/login"
import { PasswordReset, PasswordResetRequest } from "@/features/account/password-reset"
import { TwoFactorForm } from "@/features/account/two-factor"

export function LoginPage() {
  const t = useTranslations("Public.login")
  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="font-semibold text-2xl tracking-normal">{t("title")}</h1>
        <p className="text-muted-foreground text-sm">{t("description")}</p>
      </header>
      <LoginForm />
    </>
  )
}

export function TwoFactorPage() {
  const t = useTranslations("Public.twoFactor")
  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="font-semibold text-2xl tracking-normal">{t("title")}</h1>
        <p className="text-muted-foreground text-sm">{t("description")}</p>
      </header>
      <TwoFactorForm />
    </>
  )
}

export function ActivatePage() {
  return <ActivationForm />
}

export function ActivationFailedPage() {
  return <ActivationFailed />
}

export function ForgotPasswordPage() {
  return <PasswordResetRequest />
}

export function ResetPasswordPage() {
  return <PasswordReset />
}
