import { beforeEach, describe, expect, mock, test } from "bun:test"

type MockSignInResponse = {
  data: {
    user?: { id: string; role?: string }
    redirect?: boolean
    url?: string
    twoFactorRedirect?: boolean
    twoFactorMethods?: unknown
  } | null
  error: null | { message?: string; error?: string; code?: string }
}

const signInEmail = mock(async (): Promise<MockSignInResponse> => ({
  data: { user: { id: "user-1", role: "user" } },
  error: null
}))
const signInUsername = mock(async (): Promise<MockSignInResponse> => ({
  data: { user: { id: "user-1", role: "user" } },
  error: null
}))
const signInPasskey = mock(async (): Promise<MockSignInResponse> => ({
  data: { user: { id: "user-1", role: "user" } },
  error: null
}))
mock.module("@/core/auth/auth-client", () => ({
  authClient: { signIn: { email: signInEmail, username: signInUsername, passkey: signInPasskey } }
}))

import { signInWithEmailPassword, signInWithIdentifier, signInWithPasskey, signInWithUsernamePassword } from "./service"

beforeEach(() => {
  signInEmail.mockReset()
  signInUsername.mockReset()
  signInPasskey.mockReset()
})

describe("login service", () => {
  test("preserves provider redirects without a user payload for every sign-in method", async () => {
    const response = { data: { redirect: true, url: "https://app.example/callback" }, error: null }
    signInEmail.mockResolvedValue(response)
    signInUsername.mockResolvedValue(response)
    signInPasskey.mockResolvedValue(response)
    const input = { password: "password", rememberMe: true }
    for (const result of [
      await signInWithEmailPassword({ ...input, email: "user@example.com" }),
      await signInWithUsernamePassword({ ...input, username: "user" }),
      await signInWithPasskey()
    ]) {
      expect(result).toEqual({ success: true, redirecting: true })
    }
  })
  test("identifies expired OAuth authorization across sign-in methods", async () => {
    const response = { data: null, error: { error: "invalid_signature" } }
    signInEmail.mockResolvedValue(response)
    signInUsername.mockResolvedValue(response)
    signInPasskey.mockResolvedValue(response)
    const input = { password: "password", rememberMe: true }
    for (const result of [
      await signInWithEmailPassword({ ...input, email: "user@example.com" }),
      await signInWithUsernamePassword({ ...input, username: "user" }),
      await signInWithPasskey()
    ]) {
      expect(result).toEqual({ success: false, error: "oauthRequestExpired" })
    }
  })

  test("identifies a corrected email that still needs verification", async () => {
    const response = { data: null, error: { code: "EMAIL_NOT_VERIFIED" } }
    signInEmail.mockResolvedValue(response)
    signInUsername.mockResolvedValue(response)
    const input = { password: "password", rememberMe: true }
    expect(await signInWithEmailPassword({ ...input, email: "user@example.com" })).toEqual({
      success: false,
      error: "emailNotVerified"
    })
    expect(await signInWithUsernamePassword({ ...input, username: "user" })).toEqual({
      success: false,
      error: "emailNotVerified"
    })
  })

  test("signs in with a username when the identifier is not an email", async () => {
    signInUsername.mockResolvedValue({ data: { user: { id: "user-1", role: "user" } }, error: null })

    await expect(
      signInWithIdentifier({
        identifier: "user_name",
        password: "correct horse battery staple",
        rememberMe: true
      })
    ).resolves.toEqual({ success: true, role: "user" })

    expect(signInUsername).toHaveBeenCalledWith({
      username: "user_name",
      password: "correct horse battery staple",
      rememberMe: true
    })
  })

  test("signs in with an email when the identifier contains an at sign", async () => {
    signInEmail.mockResolvedValue({ data: { user: { id: "user-1", role: "user" } }, error: null })

    await expect(
      signInWithIdentifier({
        identifier: "user@example.com",
        password: "correct horse battery staple",
        rememberMe: false
      })
    ).resolves.toEqual({ success: true, role: "user" })

    expect(signInEmail).toHaveBeenCalledWith({
      email: "user@example.com",
      password: "correct horse battery staple",
      rememberMe: false
    })
  })

  test("returns the user role after sign-in", async () => {
    signInEmail.mockResolvedValue({ data: { user: { id: "user-1", role: "user" } }, error: null })
    await expect(
      signInWithEmailPassword({
        email: "user@example.com",
        password: "correct horse battery staple",
        rememberMe: true
      })
    ).resolves.toEqual({ success: true, role: "user" })

    expect(signInEmail).toHaveBeenCalledWith({
      email: "user@example.com",
      password: "correct horse battery staple",
      rememberMe: true
    })
  })

  test("returns the admin role after sign-in", async () => {
    signInEmail.mockResolvedValue({ data: { user: { id: "user-admin", role: "admin" } }, error: null })
    await expect(
      signInWithEmailPassword({
        email: "admin@example.com",
        password: "correct horse battery staple",
        rememberMe: true
      })
    ).resolves.toEqual({ success: true, role: "admin" })

    expect(signInEmail).toHaveBeenCalledWith({
      email: "admin@example.com",
      password: "correct horse battery staple",
      rememberMe: true
    })
  })

  test("returns the email sign-in error from the auth client", async () => {
    signInEmail.mockResolvedValue({
      data: { user: { id: "user-1", role: "user" } },
      error: { message: "Invalid email or password." }
    })
    await expect(
      signInWithEmailPassword({
        email: "user@example.com",
        password: "wrong password",
        rememberMe: false
      })
    ).resolves.toEqual({
      success: false,
      error: "invalidCredentials"
    })
  })

  test("returns the username sign-in error from the auth client", async () => {
    signInUsername.mockResolvedValue({
      data: { user: { id: "user-1", role: "user" } },
      error: { message: "Invalid username or password." }
    })

    await expect(
      signInWithUsernamePassword({
        username: "user_name",
        password: "wrong password",
        rememberMe: false
      })
    ).resolves.toEqual({
      success: false,
      error: "invalidCredentials"
    })
  })

  test("normalizes unexpected auth failures", async () => {
    signInEmail.mockRejectedValue(new Error("database details should not reach the client"))

    await expect(
      signInWithEmailPassword({
        email: "user@example.com",
        password: "correct horse battery staple",
        rememberMe: false
      })
    ).resolves.toEqual({
      success: false,
      error: "unavailable"
    })
  })

  test("normalizes unexpected username auth failures", async () => {
    signInUsername.mockRejectedValue(new Error("database details should not reach the client"))

    await expect(
      signInWithUsernamePassword({
        username: "user_name",
        password: "correct horse battery staple",
        rememberMe: false
      })
    ).resolves.toEqual({
      success: false,
      error: "unavailable"
    })
  })

  test("returns the available two-factor methods", async () => {
    signInEmail.mockResolvedValue({
      data: { twoFactorRedirect: true, twoFactorMethods: ["totp", 42, "otp"] },
      error: null
    })

    await expect(
      signInWithEmailPassword({
        email: "user@example.com",
        password: "correct horse battery staple",
        rememberMe: false
      })
    ).resolves.toEqual({
      success: false,
      requiresTwoFactor: true,
      methods: ["totp", "otp"]
    })
  })

  test("returns an empty two-factor method list when metadata is missing", async () => {
    signInUsername.mockResolvedValue({
      data: { twoFactorRedirect: true, twoFactorMethods: null },
      error: null
    })

    await expect(
      signInWithUsernamePassword({
        username: "user_name",
        password: "correct horse battery staple",
        rememberMe: false
      })
    ).resolves.toEqual({
      success: false,
      requiresTwoFactor: true,
      methods: []
    })
  })

  test("returns the user role after passkey sign-in", async () => {
    signInPasskey.mockResolvedValue({ data: { user: { id: "user-1", role: "user" } }, error: null })

    await expect(signInWithPasskey()).resolves.toEqual({
      success: true,
      role: "user"
    })

    expect(signInPasskey).toHaveBeenCalledWith()
  })

  test("returns the passkey error from the auth client", async () => {
    signInPasskey.mockResolvedValue({
      data: { user: { id: "user-1", role: "user" } },
      error: { message: "Passkey not found." }
    })

    await expect(signInWithPasskey()).resolves.toEqual({
      success: false,
      error: "passkeyFailed"
    })
  })

  test("normalizes unexpected passkey auth failures", async () => {
    signInPasskey.mockRejectedValue(new Error("webauthn details should not reach the client"))

    await expect(signInWithPasskey()).resolves.toEqual({
      success: false,
      error: "passkeyUnavailable"
    })
  })
})

test("recognizes a native email verification requirement", async () => {
  signInEmail.mockResolvedValue({ data: null, error: { code: "EMAIL_NOT_VERIFIED" } })
  expect(await signInWithEmailPassword({ email: "user@example.test", password: "password", rememberMe: true })).toEqual(
    { success: false, error: "emailNotVerified" }
  )
})
