import { beforeEach, describe, expect, mock, spyOn, test } from "bun:test"

const requestPasswordResetEndpoint = mock(async () => ({ error: null as null | { code?: string; status?: number } }))
const resetPasswordEndpoint = mock(async () => ({ error: null as null | { code?: string; status?: number } }))
const signInEmail = mock(
  async (): Promise<{ data: { user: { role: string } } | null; error: { code: string } | null }> => ({
    data: { user: { role: "user" } },
    error: null
  })
)

mock.module("@/core/auth/auth-client", () => ({
  authClient: {
    requestPasswordReset: requestPasswordResetEndpoint,
    resetPassword: resetPasswordEndpoint,
    signIn: { email: signInEmail }
  }
}))

import { requestPasswordReset, resetPassword } from "./service"

/** Captures the console until the end of the scope that holds it with `using`. */
function captureConsole() {
  const warn = spyOn(console, "warn").mockImplementation(() => {})
  const error = spyOn(console, "error").mockImplementation(() => {})
  return {
    warn,
    error,
    [Symbol.dispose]() {
      warn.mockRestore()
      error.mockRestore()
    }
  }
}

beforeEach(() => {
  requestPasswordResetEndpoint.mockReset()
  resetPasswordEndpoint.mockReset()
  signInEmail.mockReset()
  signInEmail.mockResolvedValue({ data: { user: { role: "user" } }, error: null })
})

describe("password reset service", () => {
  test("requests a password reset successfully", async () => {
    requestPasswordResetEndpoint.mockResolvedValue({ error: null })

    await expect(requestPasswordReset("user@example.com")).resolves.toEqual({ success: true })

    expect(requestPasswordResetEndpoint).toHaveBeenCalledWith({
      email: "user@example.com",
      redirectTo: "/reset-password?email=user%40example.com"
    })
  })

  test("classifies server errors while requesting a reset as network failures", async () => {
    using logs = captureConsole()
    requestPasswordResetEndpoint.mockResolvedValue({ error: { code: "INTERNAL_ERROR", status: 500 } })

    await expect(requestPasswordReset("user@example.com")).resolves.toEqual({
      success: false,
      kind: "request-network",
      error: "request-network"
    })
    expect(logs.warn).toHaveBeenCalledWith("auth.password-reset.request-failed", {
      errorCode: "INTERNAL_ERROR",
      status: 500
    })
  })

  test("normalizes password reset request errors", async () => {
    using logs = captureConsole()
    requestPasswordResetEndpoint.mockResolvedValue({ error: { code: "BAD_REQUEST", status: 400 } })

    await expect(requestPasswordReset("user@example.com")).resolves.toEqual({
      success: false,
      kind: "request-failed",
      error: "request-failed"
    })
    expect(logs.warn).toHaveBeenCalledWith("auth.password-reset.request-failed", {
      errorCode: "BAD_REQUEST",
      status: 400
    })
  })

  test("classifies invalid reset tokens separately from transient failures", async () => {
    using logs = captureConsole()
    resetPasswordEndpoint.mockResolvedValue({ error: { code: "INVALID_TOKEN", status: 400 } })

    await expect(resetPassword("expired-token", "user@example.com", "correct horse battery staple")).resolves.toEqual({
      success: false,
      kind: "invalid-reset-token",
      error: "invalid-reset-token"
    })

    resetPasswordEndpoint.mockResolvedValue({ error: { code: "INTERNAL_ERROR", status: 500 } })
    await expect(resetPassword("valid-token", "user@example.com", "correct horse battery staple")).resolves.toEqual({
      success: false,
      kind: "network",
      error: "network"
    })
    expect(logs.warn).toHaveBeenCalledWith("auth.password-reset.failed", {
      kind: "invalid-reset-token",
      errorCode: "INVALID_TOKEN"
    })
    expect(logs.warn).toHaveBeenCalledWith("auth.password-reset.failed", {
      kind: "network",
      errorCode: "INTERNAL_ERROR"
    })
  })

  test("handles expired and unknown reset errors", async () => {
    using logs = captureConsole()
    resetPasswordEndpoint.mockResolvedValue({ error: { code: "TOKEN_EXPIRED", status: 400 } })

    await expect(resetPassword("expired-token", "user@example.com", "correct horse battery staple")).resolves.toEqual({
      success: false,
      kind: "invalid-reset-token",
      error: "invalid-reset-token"
    })

    resetPasswordEndpoint.mockResolvedValue({ error: { code: "BAD_REQUEST", status: 400 } })
    await expect(resetPassword("unknown-token", "user@example.com", "correct horse battery staple")).resolves.toEqual({
      success: false,
      kind: "unknown",
      error: "unknown"
    })
    expect(logs.warn).toHaveBeenCalledWith("auth.password-reset.failed", {
      kind: "invalid-reset-token",
      errorCode: "TOKEN_EXPIRED"
    })
    expect(logs.warn).toHaveBeenCalledWith("auth.password-reset.failed", { kind: "unknown", errorCode: "BAD_REQUEST" })
  })

  test("resets a password successfully", async () => {
    resetPasswordEndpoint.mockResolvedValue({ error: null })

    await expect(resetPassword("valid-token", "user@example.com", "correct horse battery staple")).resolves.toEqual({
      success: true,
      signIn: { success: true, role: "user" }
    })

    expect(resetPasswordEndpoint).toHaveBeenCalledWith({
      newPassword: "correct horse battery staple",
      token: "valid-token"
    })
    expect(signInEmail).toHaveBeenCalledWith({
      email: "user@example.com",
      password: "correct horse battery staple",
      rememberMe: true
    })
  })

  test("reports that the initial password was set but email verification is still required", async () => {
    resetPasswordEndpoint.mockResolvedValue({ error: null })
    signInEmail.mockResolvedValue({ data: null, error: { code: "EMAIL_NOT_VERIFIED" } })
    await expect(resetPassword("valid-token", "user@example.com", "correct horse battery staple")).resolves.toEqual({
      success: true,
      verificationRequired: true
    })
  })

  test("continues to two-factor verification after the password is updated", async () => {
    resetPasswordEndpoint.mockResolvedValue({ error: null })
    signInEmail.mockResolvedValue({
      data: { twoFactorRedirect: true, twoFactorMethods: ["totp", "otp"] },
      error: null
    } as never)

    await expect(resetPassword("valid-token", "user@example.com", "correct horse battery staple")).resolves.toEqual({
      success: true,
      requiresTwoFactor: true,
      methods: ["totp", "otp"]
    })
  })

  test("keeps the password update successful when automatic sign-in is unavailable", async () => {
    resetPasswordEndpoint.mockResolvedValue({ error: null })
    signInEmail.mockRejectedValue(new Error("Network unavailable"))

    await expect(resetPassword("valid-token", "user@example.com", "correct horse battery staple")).resolves.toEqual({
      success: true,
      signInRequired: true
    })
  })

  test("normalizes reset password exceptions without exposing details", async () => {
    using logs = captureConsole()
    resetPasswordEndpoint.mockRejectedValue(new Error("database details should not reach the client"))

    await expect(resetPassword("valid-token", "user@example.com", "correct horse battery staple")).resolves.toEqual({
      success: false,
      kind: "network",
      error: "network"
    })
    expect(logs.error).toHaveBeenCalledWith("auth.password-reset.failed", { kind: "network", errorName: "Error" })
  })

  test("normalizes request exceptions without exposing details", async () => {
    using logs = captureConsole()
    requestPasswordResetEndpoint.mockRejectedValue(new Error("SMTP details should not reach the client"))

    await expect(requestPasswordReset("user@example.com")).resolves.toEqual({
      success: false,
      kind: "request-network",
      error: "request-network"
    })
    expect(logs.error).toHaveBeenCalledWith("auth.password-reset.request-failed", {
      kind: "network",
      errorName: "Error"
    })
  })
})
