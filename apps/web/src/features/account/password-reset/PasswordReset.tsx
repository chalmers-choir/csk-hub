import { getRouteApi, Link, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { useSessionChanged } from "@/core/auth/session-sync"
import { useTranslations } from "@/core/i18n/translations"
import { getPostLoginPath, twoFactorPath } from "@/core/navigation/navigation-utils"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { PasswordResetForm } from "./PasswordResetForm"
import { PasswordResetRequestForm } from "./PasswordResetRequestForm"
import type { PasswordResetCompletion } from "./service"

export function PasswordResetRequest() {
  const t = useTranslations("Public.passwordReset")
  const [isComplete, setIsComplete] = useState(false)

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 id="password-reset-title" className="font-semibold text-2xl tracking-normal">
          {isComplete ? t("completeTitle") : t("requestTitle")}
        </h1>
        <p id="password-reset-description" className="text-muted-foreground text-sm">
          {isComplete ? t("completeDescription") : t("requestDescription")}
        </p>
      </header>
      {isComplete ? (
        <div role="status">
          <Link to="/login" className="text-sm underline underline-offset-4">
            {t("returnToSignIn")}
          </Link>
        </div>
      ) : (
        <PasswordResetRequestForm onSuccess={() => setIsComplete(true)} />
      )}
    </>
  )
}

const resetPasswordRoute = getRouteApi("/_public/_sign-in/reset-password")

export function PasswordReset() {
  const t = useTranslations("Public.passwordReset")
  const tInfo = useTranslations("Public.info")
  const sessionChanged = useSessionChanged()
  const navigate = useNavigate()
  const { token, email = "", error } = resetPasswordRoute.useSearch()
  const invalidLink = error === "INVALID_TOKEN" || !token
  const [freshRequested, setFreshRequested] = useState(false)
  const [resetCompleted, setResetCompleted] = useState(false)
  const [verificationRequired, setVerificationRequired] = useState(false)

  if (invalidLink) {
    return (
      <>
        <header className="flex flex-col gap-1">
          <h1 className="font-semibold text-2xl tracking-normal">{t("newPasswordTitle")}</h1>
          <p className="text-muted-foreground text-sm">{t("newPasswordDescription")}</p>
        </header>
        <Alert variant="destructive">
          <AlertDescription>{t("invalidLink")}</AlertDescription>
        </Alert>
        {freshRequested ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t("completeDescription")}
          </p>
        ) : (
          <PasswordResetRequestForm initialEmail={email} onSuccess={() => setFreshRequested(true)} />
        )}
      </>
    )
  }

  async function handleResetSuccess(completion: PasswordResetCompletion) {
    if ("signIn" in completion) {
      try {
        await sessionChanged(getPostLoginPath(completion.signIn.role))
      } catch {
        // The password was already changed. Do not invite the member to submit the spent token again.
        setResetCompleted(true)
      }
      return
    }

    if ("requiresTwoFactor" in completion) {
      void navigate({ href: twoFactorPath(completion.methods), replace: true })
      return
    }

    setVerificationRequired("verificationRequired" in completion)
    setResetCompleted(true)
  }

  if (resetCompleted) {
    return (
      <>
        <header className="flex flex-col gap-1">
          <h1 id="password-reset-title" className="font-semibold text-2xl tracking-normal">
            {t("resetCompleteTitle")}
          </h1>
          <p id="password-reset-description" className="text-muted-foreground text-sm">
            {verificationRequired ? t("verificationRequired") : t("resetCompleteDescription")}
          </p>
        </header>
        <div role="status">
          <Link to="/login" className="text-sm underline underline-offset-4">
            {t("returnToSignIn")}
          </Link>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 id="password-reset-title" className="font-semibold text-2xl tracking-normal">
          {t("newPasswordTitle")}
        </h1>
        <p id="password-reset-description" className="text-muted-foreground text-sm">
          {t("resetDescription")}
        </p>
      </header>
      <p className="text-sm">
        {t.rich("firstPasswordPrivacy", {
          policy: () => (
            <Link to="/privacy" target="_blank" rel="noreferrer" className="underline underline-offset-4">
              {tInfo("privacyTitle")}
            </Link>
          )
        })}
      </p>
      <PasswordResetForm token={token} initialEmail={email} onSuccess={handleResetSuccess} />
    </>
  )
}
