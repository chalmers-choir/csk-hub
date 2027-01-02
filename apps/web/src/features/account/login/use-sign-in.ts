import { getRouteApi, useLocation, useNavigate } from "@tanstack/react-router"
import { useRef, useState } from "react"
import { withOAuthQuery } from "@/core/auth/oauth/continuation"
import { useSessionChanged } from "@/core/auth/session-sync"
import { useTranslations } from "@/core/i18n/translations"
import { getPostLoginPath, twoFactorPath } from "@/core/navigation/navigation-utils"
import type { LoginResult } from "./service"

const loginRoute = getRouteApi("/_public/_sign-in/login")

type SignInMethod = "password" | "passkey" | "demo"

/**
 * Signs in one attempt at a time, by whichever method, and leaves for the app or the second factor.
 * `method` stays set while an attempt runs and after it succeeds, until the page is left.
 */
export function useSignIn() {
  const t = useTranslations("Public.login")
  const sessionChanged = useSessionChanged()
  const navigate = useNavigate()
  const { returnTo } = loginRoute.useSearch()
  const oauthQuery = useLocation({ select: (location) => location.searchStr })
  const [method, setMethod] = useState<SignInMethod>()
  const [error, setError] = useState<string | null>(null)
  const [verificationEmail, setVerificationEmail] = useState<string>()
  const inProgress = useRef(false)

  async function submitSignIn(method: SignInMethod, signIn: () => Promise<LoginResult>, identifier?: string) {
    if (inProgress.current) return
    inProgress.current = true
    setMethod(method)
    setError(null)
    setVerificationEmail(undefined)

    const result = await signIn()

    if (result.success) {
      if (result.redirecting) return
      try {
        await sessionChanged(getPostLoginPath(result.role, returnTo))
        return
      } catch {
        setError(t("errors.unavailable"))
        inProgress.current = false
        setMethod(undefined)
        return
      }
    }

    if ("requiresTwoFactor" in result) {
      // The signed OAuth request travels as it is, so this navigation takes a whole address.
      void navigate({ href: withOAuthQuery(twoFactorPath(result.methods, returnTo), oauthQuery), replace: true })
      return
    }

    if (result.error === "emailNotVerified" && identifier?.includes("@")) {
      setVerificationEmail(identifier.trim().toLowerCase())
    }
    const demoAccountMissing = method === "demo" && result.error === "invalidCredentials"
    setError(demoAccountMissing ? t("demo.missing") : t(`errors.${result.error}`))
    inProgress.current = false
    setMethod(undefined)
  }

  return { submitSignIn, method, error, verificationEmail }
}
