import { getRouteApi, useLocation } from "@tanstack/react-router"
import { useRef, useState } from "react"
import { authClient } from "@/core/auth/auth-client"
import { getOAuthResumePath } from "@/core/auth/oauth/continuation"
import { useSessionChanged } from "@/core/auth/session-sync"
import { useTranslations } from "@/core/i18n/translations"
import { getPostLoginPath } from "@/core/navigation/navigation-utils"
import { getAvailableMethods, type TwoFactorMethod, verifyTwoFactorMethod } from "./service"

const twoFactorRoute = getRouteApi("/_public/_sign-in/two-factor")

export function useTwoFactorForm() {
  const t = useTranslations("Public.twoFactor")
  const sessionChanged = useSessionChanged()
  const search = twoFactorRoute.useSearch()
  const methods = search.methods?.split(",") ?? ["totp"]
  const returnTo = search.returnTo
  const oauthQuery = useLocation({ select: (location) => location.searchStr })
  const availableMethods = getAvailableMethods(methods)
  const [method, setMethod] = useState<TwoFactorMethod>("totp")
  const [code, setCode] = useState("")
  const [trustDevice, setTrustDevice] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState(false)
  const operationInProgress = useRef(false)

  async function verify(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (operationInProgress.current) return
    operationInProgress.current = true
    setError(undefined)
    setPending(true)
    let navigating = false
    try {
      const result = await verifyTwoFactorMethod(method, code, trustDevice)
      if (!result.success) {
        if ("unavailable" in result) {
          try {
            const { data } = await authClient.getSession({ query: { disableCookieCache: true } })
            if (data && new URLSearchParams(oauthQuery).has("sig")) {
              const resumePath = getOAuthResumePath(oauthQuery, new Date(data.session.createdAt))
              if (resumePath) {
                window.location.replace(resumePath)
                navigating = true
                return
              }
            } else if (data) {
              await sessionChanged(getPostLoginPath(data.user.role, returnTo))
              navigating = true
              return
            }
          } catch {
            // Keep the verification form available when session reconciliation also fails.
          }
          setError(t("requestFailed"))
          return
        }

        setError(t(`errors.${result.error}`))
        return
      }

      if (!result.redirecting) {
        try {
          await sessionChanged(getPostLoginPath(result.role, returnTo))
        } catch {
          setError(t("requestFailed"))
          return
        }
      }
      navigating = true
    } finally {
      if (!navigating) {
        setPending(false)
        operationInProgress.current = false
      }
    }
  }

  function selectMethod(nextMethod: TwoFactorMethod) {
    setMethod(nextMethod)
    setCode("")
    setError(undefined)
  }

  return {
    availableMethods,
    code,
    error,
    method,
    pending,
    selectMethod,
    setCode,
    setTrustDevice,
    trustDevice,
    verify
  }
}
