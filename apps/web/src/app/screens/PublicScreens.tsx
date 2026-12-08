import { app } from "@csk-hub/shared/core/config/app"
import { Link } from "@tanstack/react-router"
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

const articleClass =
  "relative left-1/2 w-[min(56rem,calc(100vw-2rem))] -translate-x-1/2 space-y-6 text-sm leading-relaxed"

export function SupportPage() {
  const t = useTranslations("Public.info")
  return (
    <article className={articleClass}>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">{t("supportTitle")}</h1>
        <p>{t("supportIntro")}</p>
      </header>
      <section className="space-y-2">
        <h2 className="font-semibold">{t("contactTitle")}</h2>
        <a href={`mailto:${app.contactEmail}`} className="break-all underline underline-offset-4">
          {app.contactEmail}
        </a>
        <p>{t("supportDetails")}</p>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">{t("loginHelpTitle")}</h2>
        <p>{t("loginHelpBody")}</p>
        <Link to="/forgot-password" className="block underline underline-offset-4">
          {t("resetPassword")}
        </Link>
        <Link to="/login" className="block underline underline-offset-4">
          {t("signIn")}
        </Link>
      </section>
    </article>
  )
}
