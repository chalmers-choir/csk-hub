import { beforeEach, describe, expect, mock, test } from "bun:test"

type Response = { error: null | { message?: string; error?: string }; data?: { redirect: boolean; url: string } }

const verifyTotp = mock(async (): Promise<Response> => ({ error: null }))
const verifyBackupCode = mock(async (): Promise<Response> => ({ error: null }))

mock.module("@/core/auth/auth-client", () => ({
  authClient: {
    twoFactor: { verifyTotp, verifyBackupCode }
  }
}))

import { getAvailableMethods, verifyTwoFactorMethod } from "./service"

beforeEach(() => {
  verifyTotp.mockReset()
  verifyBackupCode.mockReset()
})

describe("two-factor verification", () => {
  test("preserves provider redirects from every verification method", async () => {
    const response = { data: { redirect: true, url: "https://app.example/callback" }, error: null }
    verifyTotp.mockResolvedValue(response)
    verifyBackupCode.mockResolvedValue(response)
    for (const method of ["totp", "backup"] as const) {
      await expect(verifyTwoFactorMethod(method, "code", false)).resolves.toEqual({ success: true, redirecting: true })
    }
  })
  test("identifies expired OAuth authorization when verifying a code", async () => {
    const response = { error: { error: "invalid_signature" } }
    verifyTotp.mockResolvedValue(response)

    const expected = { success: false, error: "oauthRequestExpired" } as const
    await expect(verifyTwoFactorMethod("totp", "123456", false)).resolves.toEqual(expected)
  })

  test("keeps supported methods and ignores unknown methods", () => {
    expect(getAvailableMethods(["totp", "sms", "otp", "backup"])).toEqual(["totp"])
  })

  test("verifies each supported method through the auth client", async () => {
    verifyTotp.mockResolvedValue({ error: null })
    verifyBackupCode.mockResolvedValue({ error: null })

    await expect(verifyTwoFactorMethod("totp", "123456", true)).resolves.toEqual({ success: true })
    await expect(verifyTwoFactorMethod("backup", "recovery-code", true)).resolves.toEqual({ success: true })

    expect(verifyTotp).toHaveBeenCalledWith({ code: "123456", trustDevice: true })
    expect(verifyBackupCode).toHaveBeenCalledWith({ code: "recovery-code", trustDevice: true, disableSession: false })
  })

  test("distinguishes unavailable requests from rejected verification codes", async () => {
    verifyTotp.mockRejectedValue(new Error("Network unavailable"))
    verifyBackupCode.mockRejectedValue(new Error("Network unavailable"))

    for (const method of ["totp", "backup"] as const) {
      await expect(verifyTwoFactorMethod(method, "code", false)).resolves.toEqual({ success: false, unavailable: true })
    }
  })

  test("returns auth errors to the caller", async () => {
    verifyTotp.mockResolvedValue({ error: { message: "The code is invalid." } })

    await expect(verifyTwoFactorMethod("totp", "wrong", false)).resolves.toEqual({
      success: false,
      error: "verifyFailed"
    })
  })
})
