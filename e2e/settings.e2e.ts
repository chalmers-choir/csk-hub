import { createECDH, randomBytes } from "node:crypto"
import { expect, type Page } from "@playwright/test"
import { E2E_PASSWORD } from "./fixtures"
import { chooseLocale, signIn, sql, submitLogin, submitRateLimited } from "./support"
import { totp } from "./totp"
import { test } from "./user-fixtures"

test("a member changes language in settings, and it stays after signing out and in", async ({ page, users }) => {
  const polyglot = await users.create("Polyglot Pia")
  await chooseLocale(page, "en")
  await page.goto("/me/settings")
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fme%2Fsettings$/)
  await submitLogin(page, polyglot.email)
  await expect(page.getByRole("heading", { level: 1, name: "Account settings" })).toBeVisible()

  const saved = page.waitForResponse(
    (response) => response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/v1/account/locale"
  )
  await page.getByRole("main").getByRole("combobox", { name: "Language" }).click()
  await page.getByRole("option", { name: "Deutsch" }).click()
  expect((await saved).status()).toBe(204)
  await expect(page.getByRole("heading", { level: 1, name: "Kontoeinstellungen" })).toBeVisible()

  await page.getByRole("button", { name: "Mein Konto" }).click()
  await page.getByRole("button", { name: "Abmelden" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Anmelden" })).toBeVisible()

  // Without the browser's own choice, only the saved preference can bring German back.
  await page.context().clearCookies()
  await page.reload()
  await expect(page.getByRole("heading", { level: 1, name: "Logga in" })).toBeVisible()
  await submitLogin(page, polyglot.email, undefined, {
    identifier: "E-post eller användarnamn",
    password: "Lösenord",
    submit: "Logga in"
  })
  await expect(page.getByRole("heading", { level: 1, name: `Hallo ${polyglot.name.split(" ")[0]}` })).toBeVisible()
})

test("read receipts are an account preference, not an inbox control", async ({ page, users }) => {
  const member = await users.create("Receipt Robin")
  await signIn(page, member)
  await page.goto("/messages")
  await expect(page.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible()
  const receipts = page.getByRole("switch", { name: "Share and see read receipts" })
  await expect(receipts).toHaveCount(0)

  await page.goto("/me/settings")
  await expect(receipts).toBeChecked()
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && new URL(response.url()).pathname === "/api/v1/messaging/read-receipts"
  )
  await receipts.click()
  expect((await saved).status()).toBe(204)
  await expect(receipts).not.toBeChecked()
  await page.reload()
  await expect(receipts).not.toBeChecked()
  await receipts.click()
  await expect(receipts).toBeChecked()
})

test("a read that started before a setting was saved doesn't put the old choice back", async ({ page, users }) => {
  await signIn(page, await users.create("Receipt Rut"))
  const overtaken = Promise.withResolvers<void>()
  let reads = 0
  await page.route("**/api/v1/messaging/read-receipts", async (route) => {
    if (route.request().method() !== "GET") return route.continue()
    reads++
    const response = await route.fetch()
    if (reads > 1) await overtaken.promise
    // The app may have given up on the read by now.
    await route.fulfill({ response }).catch(() => {})
  })
  await page.goto("/me/settings")
  const receipts = page.getByRole("switch", { name: "Share and see read receipts" })
  await expect(receipts).toBeChecked()
  // Connecting to live updates reads everything on screen again.
  await expect.poll(() => reads).toBeGreaterThan(1)
  await receipts.click()
  await expect(receipts).not.toBeChecked()
  overtaken.resolve()
  await page.waitForLoadState("networkidle", { timeout: 1_000 }).catch(() => {})
  await expect(receipts).not.toBeChecked()
})

/** A browser authenticator that confirms the User's presence by itself. */
async function addVirtualAuthenticator(page: Page) {
  const devtools = await page.context().newCDPSession(page)
  await devtools.send("WebAuthn.enable")
  await devtools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  })
}

test("only authenticating with a passkey advances the sign-in time", async ({ page, users }) => {
  const member = await users.create("Passkey Pat")
  const lastSignIn = async () => {
    const result = await sql("select last_signed_in_at from user_sign_in where user_id = $1", [member.id])
    return result.rows[0].last_signed_in_at.getTime()
  }
  await addVirtualAuthenticator(page)
  await signIn(page, member)
  const passwordTime = await lastSignIn()
  await page.goto("/me/settings")
  await page.getByRole("tab", { name: "Security" }).click()
  await page.getByRole("button", { name: "Add passkey" }).click()
  await expect(page.getByText("Passkey added.")).toBeVisible()
  await page.getByRole("button", { name: "My account" }).click()
  await page.getByRole("button", { name: "Sign out", exact: true }).click()
  await expect(page).toHaveURL(/\/login/)
  expect(await lastSignIn()).toBe(passwordTime)
  await page.getByRole("button", { name: "Sign in with a passkey" }).click()
  await expect(page).not.toHaveURL(/\/login/)
  expect(await lastSignIn()).toBeGreaterThan(passwordTime)
})

test("a member manages their password, passkeys, sessions and authenticator app", async ({ page, users }) => {
  const keyholder = await users.create("Keyholder Kim")
  await addVirtualAuthenticator(page)
  await signIn(page, keyholder)
  await page.goto("/me/settings")

  // The theme switch lives in the account menu.
  await page.getByRole("button", { name: "My account" }).click()
  await page.getByRole("button", { name: "Dark", exact: true }).click()
  await expect(page.locator("html")).toHaveClass(/\bdark\b/)
  await page.keyboard.press("Escape")

  await page.getByRole("tab", { name: "Security" }).click()

  await test.step("a wrong current password does not change the password", async () => {
    await page.getByLabel("Current password").fill("not-the-password")
    await page.getByLabel("New password", { exact: true }).fill("a-brand-new-password")
    await page.getByLabel("Confirm new password").fill("a-brand-new-password")
    await page.getByRole("button", { name: "Change password" }).click()
    await expect(page.getByText("Unable to change your password.")).toBeVisible()
  })

  await test.step("a passkey is added and removed", async () => {
    await expect(page.getByText("No passkeys registered.")).toBeVisible()
    await page.getByLabel("New passkey name (optional)").fill("Journey key")
    await page.getByRole("button", { name: "Add passkey" }).click()
    await expect(page.getByText("Passkey added.")).toBeVisible()
    await expect(page.getByText("Journey key", { exact: true })).toBeVisible()

    await page.getByRole("button", { name: "Rename" }).click()
    await page.getByLabel("Passkey name", { exact: true }).fill("Renamed key")
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(page.getByText("Renamed key", { exact: true })).toBeVisible()

    await page.getByRole("button", { name: "Delete", exact: true }).first().click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete passkey" }).click()
    await expect(page.getByText("No passkeys registered.")).toBeVisible()
  })

  await test.step("another device's session is revoked", async () => {
    // Stands in for a sign-in on another device.
    await sql(
      `insert into session (id, token, user_id, user_agent, expires_at, created_at, updated_at)
       values ($1, $1, $2, 'Journey other device', now() + interval '1 day', now(), now())`,
      [crypto.randomUUID(), keyholder.id]
    )
    await page.reload()
    await page.getByRole("tab", { name: "Security" }).click()
    const otherDevice = page
      .locator("div.rounded-2xl")
      .filter({ has: page.getByText("Journey other device", { exact: true }) })
    await otherDevice.getByRole("button", { name: "Delete", exact: true }).click()
    await expect(page.getByText("Journey other device")).toHaveCount(0)
    await expect(page.getByText("This device", { exact: true })).toBeVisible()
    const left = await sql("select 1 from session where user_id = $1 and user_agent = 'Journey other device'", [
      keyholder.id
    ])
    expect(left.rowCount).toBe(0)
  })

  const toggle = page.getByRole("switch", { name: "Enable two-factor authentication" })

  await test.step("two-factor setup is refused without the password, then verified", async () => {
    await toggle.click()
    const password = page.getByRole("main").locator('input[name="password"]')
    const add = page.getByRole("button", { name: "Add authenticator app" })
    await password.fill("not-the-password")
    await submitRateLimited(page, add, "/api/auth/two-factor/enable")
    await expect(page.getByText("Unable to enable two-factor authentication.")).toBeVisible()

    await password.fill(E2E_PASSWORD)
    const enabled = await submitRateLimited(page, add, "/api/auth/two-factor/enable")
    const { totpURI } = (await enabled.json()) as { totpURI: string }
    await expect(page.getByRole("img", { name: "Authenticator app setup QR code" })).toBeVisible()
    await expect(page.getByText("Save these backup codes")).toBeVisible()

    await page.getByLabel("Verification code").fill(totp(new URL(totpURI).searchParams.get("secret") ?? ""))
    await submitRateLimited(
      page,
      page.getByRole("button", { name: "Verify and enable" }),
      "/api/auth/two-factor/verify-totp"
    )
    await expect(page.getByText("Authenticator app enabled.")).toBeVisible()
    await expect(toggle).toBeChecked()
  })

  await test.step("two-factor authentication is turned off", async () => {
    await toggle.click()
    await page.getByRole("main").locator('input[name="password"]').fill(E2E_PASSWORD)
    await submitRateLimited(page, page.getByRole("button", { name: "Turn off 2FA" }), "/api/auth/two-factor/disable")
    await expect(page.getByText("Two-factor authentication disabled.")).toBeVisible()
    await expect(toggle).not.toBeChecked()
  })
})

/**
 * Replaces the browser's push service, which needs Google's, with one that answers locally. The
 * permission prompt's answer is whatever `localStorage["journey-push-answer"]` says.
 */
async function stubPushManager(page: Page, subscription: { endpoint: string; p256dh: string; auth: string }) {
  await page.addInitScript(({ endpoint, p256dh, auth }) => {
    const subscribed = "journey-push-subscribed"
    const fake = {
      endpoint,
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }),
      unsubscribe: async () => {
        localStorage.removeItem(subscribed)
        return true
      }
    } as unknown as PushSubscription
    PushManager.prototype.getSubscription = async () => (localStorage.getItem(subscribed) ? fake : null)
    PushManager.prototype.subscribe = async () => {
      localStorage.setItem(subscribed, "yes")
      return fake
    }
    let permission: NotificationPermission = "default"
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => permission })
    Notification.requestPermission = async () => {
      permission = (localStorage.getItem("journey-push-answer") ?? "granted") as NotificationPermission
      return permission
    }
  }, subscription)
}

test("a member is refused, then allows push notifications, and signing out removes the binding", async ({
  page,
  users
}) => {
  const keyholder = await users.create("Keyholder Kim")
  const endpoint = `https://fcm.googleapis.com/fcm/send/journey-${crypto.randomUUID()}`
  await stubPushManager(page, {
    endpoint,
    p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
    auth: randomBytes(16).toString("base64url")
  })
  const bindings = async () => (await sql("select user_id from push_subscription where endpoint = $1", [endpoint])).rows
  await signIn(page, keyholder)
  await page.goto("/me/settings")
  await page.getByRole("tab", { name: "Notifications" }).click()
  const enable = page.getByRole("button", { name: "Enable notifications" })
  const enabled = page.getByRole("main").getByText("Push notifications are enabled on this device.").first()
  const disabled = page.getByRole("main").getByText("Push notifications are disabled on this device.").first()

  await page.evaluate(() => localStorage.setItem("journey-push-answer", "denied"))
  await enable.click()
  await expect(page.getByText("Notifications were not allowed.")).toBeVisible()
  await enable.click()
  await expect(page.getByText("Notifications are blocked for this site.")).toBeVisible()
  expect(await bindings()).toEqual([])

  // A reload is the member allowing notifications again in the browser's settings.
  await page.evaluate(() => localStorage.removeItem("journey-push-answer"))
  await page.reload()
  await page.getByRole("tab", { name: "Notifications" }).click()
  await enable.click()
  await expect(enabled).toBeVisible()
  expect(await bindings()).toEqual([{ user_id: keyholder.id }])

  await page.getByRole("button", { name: "Disable notifications" }).click()
  await expect(disabled).toBeVisible()
  expect(await bindings()).toEqual([])

  await enable.click()
  await expect(enabled).toBeVisible()
  await page.getByRole("button", { name: "My account" }).click()
  await page.getByRole("button", { name: "Logout" }).click()
  await expect(page).toHaveURL(/\/login$/)
  expect(await bindings()).toEqual([])
})
