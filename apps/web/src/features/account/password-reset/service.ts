import { getErrorCode, getErrorName, getErrorStatus } from "@csk-hub/shared/shared/errors"
import { authClient } from "@/core/auth/auth-client"
import type { AppPath } from "@/core/navigation/navigation-utils"
import { type LoginResult, signInWithEmailPassword } from "../login/service"

/** The reset email links here; the API sends it to the address the User entered. */
const RESET_PASSWORD = "/reset-password" satisfies AppPath

export type PasswordResetFailureKind =
  | "request-failed"
  | "request-network"
  | "invalid-reset-token"
  | "network"
  | "unknown"
export type PasswordResetRequestResult =
  | { success: true }
  | { success: false; kind: PasswordResetFailureKind; error: string }
export type PasswordResetCompletion =
  | { success: true; signIn: Extract<LoginResult, { success: true }> }
  | { success: true; requiresTwoFactor: true; methods: string[] }
  | { success: true; verificationRequired: true }
  | { success: true; signInRequired: true }

export type PasswordResetResult =
  | PasswordResetCompletion
  | { success: false; kind: PasswordResetFailureKind; error: string }

export async function requestPasswordReset(email: string): Promise<PasswordResetRequestResult> {
  try {
    const result = await authClient.requestPasswordReset({
      email,
      redirectTo: `${RESET_PASSWORD}?email=${encodeURIComponent(email)}`
    })

    if (result.error) {
      console.warn("auth.password-reset.request-failed", {
        errorCode: getErrorCode(result.error),
        status: getErrorStatus(result.error)
      })
      const kind = getErrorStatus(result.error) >= 500 ? "request-network" : "request-failed"
      return { success: false, kind, error: kind }
    }
    return { success: true }
  } catch (error) {
    console.error("auth.password-reset.request-failed", { kind: "network", errorName: getErrorName(error) })
    return { success: false, kind: "request-network", error: "request-network" }
  }
}

export async function resetPassword(token: string, email: string, newPassword: string): Promise<PasswordResetResult> {
  try {
    const result = await authClient.resetPassword({ newPassword, token })
    if (result.error) {
      const kind = getFailureKind(result.error)
      console.warn("auth.password-reset.failed", { kind, errorCode: getErrorCode(result.error) })
      return { success: false, kind, error: kind }
    }
    const signIn = await signInWithEmailPassword({ email, password: newPassword, rememberMe: true })
    if (signIn.success) return { success: true, signIn }
    if ("requiresTwoFactor" in signIn) {
      return { success: true, requiresTwoFactor: true, methods: signIn.methods }
    }

    if (signIn.error === "emailNotVerified") return { success: true, verificationRequired: true }
    return { success: true, signInRequired: true }
  } catch (error) {
    console.error("auth.password-reset.failed", { kind: "network", errorName: getErrorName(error) })
    return { success: false, kind: "network", error: "network" }
  }
}

function getFailureKind(error: unknown): PasswordResetFailureKind {
  const status = getErrorStatus(error)
  if (status >= 500) return "network"

  const code = getErrorCode(error)
  return ["INVALID_TOKEN", "TOKEN_EXPIRED", "INVALID_RESET_TOKEN"].includes(code) ? "invalid-reset-token" : "unknown"
}
