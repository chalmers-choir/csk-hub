import { createECDH, randomBytes } from "node:crypto"
import { expect, type Page } from "@playwright/test"
import { E2E_PASSWORD } from "./fixtures"
import { addSection, chooseLocale, holdBack, signIn, sql, submitLogin, submitRateLimited } from "./support"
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

test("editing and saving a username reveals the updated handle without a visible success banner", async ({
  page,
  users
}) => {
  const member = await users.create("Username editor")
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, member)
  await page.goto("/me/settings")
  const row = page
    .locator("dt")
    .filter({ hasText: /^Username$/ })
    .locator("..")
  await expect(row.getByText(`@${member.username}`)).toBeVisible()
  await row.getByRole("button", { name: "Edit", exact: true }).click()
  const input = row.getByRole("textbox", { name: "Username" })
  await expect(input).toBeVisible()
  await expect(row.locator("[data-reveal-motion]")).toHaveAttribute("data-reveal-motion", "enabled")
  const next = `updated${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`
  await input.fill(next)
  const save = row.getByRole("button", { name: "Save username" })
  await expect(save).toBeEnabled()
  const rejected = Promise.withResolvers<void>()
  await page.route(
    "**/api/auth/update-user",
    async (route) => {
      await rejected.promise
      await route.fulfill({ status: 400, json: { code: "USERNAME_IS_ALREADY_TAKEN" } })
    },
    { times: 1 }
  )
  try {
    await save.click()
    await expect(row.getByText(`@${next}`)).toBeVisible()
    await expect(input).toHaveCount(0)
    expect((await sql('select username from "user" where id=$1', [member.id])).rows[0]?.username).toBe(member.username)
  } finally {
    rejected.resolve()
  }
  await expect(row.getByText("Unable to update your username right now. Please try again.")).toBeVisible()
  await expect(input).toHaveValue(next)
  await expect(save).toBeEnabled()
  await save.click()
  await expect(row.getByText(`@${next}`)).toBeVisible()
  await expect(row.getByRole("textbox", { name: "Username" })).toHaveCount(0)
  await expect(row.locator("[data-reveal-motion]")).toHaveAttribute("data-reveal-motion", "enabled")
  await expect(row.getByRole("status")).toHaveText("Username updated.")
  await expect(row.getByRole("status")).toHaveClass(/sr-only/)
  await expect(row.getByRole("alert")).toHaveCount(0)
  for (const name of ["Security", "Profile"]) {
    await page.getByRole("tab", { name, exact: true }).click()
    const panel = page.getByRole("tabpanel", { name, exact: true })
    await expect(panel).toBeVisible()
    await expect(panel.locator(":scope > [data-reveal-motion]")).toHaveAttribute("data-reveal-motion", "enabled")
  }
  await expect(row.getByText(`@${next}`)).toBeVisible()
  await page.reload()
  await expect(row.getByText(`@${next}`)).toBeVisible()
})

test("voice settings remain read-only until editing and immediately show a saved choice with rollback on error", async ({
  page,
  users
}) => {
  test.setTimeout(60_000)
  const member = await users.create("Voice setting singer")
  const { rows } = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [
    `KK${crypto.randomUUID().slice(0, 8)}`
  ])
  const choirId = rows[0].id
  await sql("insert into choir (group_id) values ($1)", [choirId])
  const sectionId = await addSection(choirId, "B")
  await sql(
    `with placement as (
       insert into choir_placement (user_id, choir_id, start_date) values ($1, $2, '2020-01-01') returning id
     )
     insert into voice_period (placement_id, start_date, section_id, voice)
     select id, '2020-01-01', $3, 'B2' from placement`,
    [member.id, choirId, sectionId]
  )
  await sql("insert into voice_capability (user_id, voice) values ($1, 'B2') on conflict do nothing", [member.id])
  const failed = Promise.withResolvers<void>()
  const saved = Promise.withResolvers<void>()
  const path = `**/api/v1/members/${member.id}/profile`
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await signIn(page, member)
    await page.goto("/me/settings")
    const card = page.getByRole("region", { name: "Can sing", exact: true })
    const edit = card.getByRole("button", { name: "Edit", exact: true })
    const a1 = card.getByRole("checkbox", { name: "A1", exact: true })
    const b2 = card.getByRole("checkbox", { name: "B2", exact: true })
    const save = card.getByRole("button", { name: "Save", exact: true })
    await expect(card.getByRole("checkbox")).toHaveCount(0)
    await expect(card.getByText("B2: can sing", { exact: true })).toBeVisible()
    await expect(card.getByText("A1: not reported", { exact: true })).toBeVisible()
    await edit.click()
    await expect(b2).toBeChecked()
    await expect(b2).toBeDisabled()
    await a1.click()
    await card.getByRole("button", { name: "Cancel" }).click()
    await expect(card.getByText("A1: not reported", { exact: true })).toBeVisible()

    await edit.click()
    await a1.click()
    await page.route(path, async (route) => {
      if (route.request().method() !== "PUT") return route.continue()
      await failed.promise
      await route.fulfill({ status: 500, json: {} })
    })
    await save.click()
    await expect(card.getByText("A1: can sing", { exact: true })).toBeVisible()
    await expect(card.getByRole("checkbox")).toHaveCount(0)
    expect((await sql("select voice from voice_capability where user_id=$1", [member.id])).rows).toEqual([
      { voice: "B2" }
    ])
    failed.resolve()
    await expect(card.getByText("Your profile could not be saved. Please try again.")).toBeVisible()
    await expect(a1).toBeChecked()
    await expect(b2).toBeDisabled()
    await card.getByRole("button", { name: "Cancel" }).click()
    await expect(card.getByText("A1: not reported", { exact: true })).toBeVisible()
    await page.unroute(path)

    await edit.click()
    await a1.click()
    await page.route(path, async (route) => {
      if (route.request().method() === "PUT") await saved.promise
      await route.continue()
    })
    await save.click()
    await expect(card.getByText("A1: can sing", { exact: true })).toBeVisible()
    await expect(card.getByText("B2: can sing", { exact: true })).toBeVisible()
    await expect(card.getByRole("checkbox")).toHaveCount(0)
    saved.resolve()
    await expect(edit).toBeEnabled()
    await expect(card.getByText("Your profile has been saved.")).toHaveCount(0)
    await expect
      .poll(async () =>
        (await sql("select voice from voice_capability where user_id=$1 order by voice", [member.id])).rows.map(
          (row) => row.voice
        )
      )
      .toEqual(["A1", "B2"])
    await page.reload()
    await expect(card.getByText("A1: can sing", { exact: true })).toBeVisible()
    await expect(card.getByText("B2: can sing", { exact: true })).toBeVisible()
  } finally {
    failed.resolve()
    saved.resolve()
    await sql("delete from choir_placement where choir_id=$1", [choirId])
    await sql(
      `with removed as (delete from section where group_id=$1 returning group_id)
       delete from "group" where id in (select group_id from removed)`,
      [sectionId]
    )
    await sql(
      `with removed as (delete from choir where group_id=$1 returning group_id)
       delete from "group" where id in (select group_id from removed)`,
      [choirId]
    )
  }
})

test("a valid older session can see and revoke its other devices without exposing tokens", async ({ page, users }) => {
  const member = await users.create("Session owner")
  await signIn(page, member)
  await sql("update session set created_at=now()-interval '25 hours' where user_id=$1", [member.id])
  const otherId = crypto.randomUUID()
  const otherToken = crypto.randomUUID()
  await sql(
    `insert into session (id, token, user_id, user_agent, expires_at, created_at, updated_at)
     values ($1, $2, $3, 'Other browser', now()+interval '1 day', now(), now())`,
    [otherId, otherToken, member.id]
  )
  const loaded = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" && new URL(response.url()).pathname === "/api/v1/account/sessions"
  )
  await page.goto("/me/settings?tab=security")
  await expect(page.getByText("This device", { exact: true })).toBeVisible()
  const other = page.locator("div.rounded-2xl").filter({ has: page.getByText("Other browser", { exact: true }) })
  await expect(other).toBeVisible()
  const data = await (await loaded).json()
  expect(JSON.stringify(data)).not.toContain(otherToken)
  expect(data).toContainEqual(expect.objectContaining({ id: otherId }))
  const revoked = page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" &&
      new URL(response.url()).pathname === `/api/v1/account/sessions/${otherId}`
  )
  await other.getByRole("button", { name: "Delete", exact: true }).click()
  expect((await revoked).status()).toBe(204)
  await expect(other).toHaveCount(0)
  await expect(page.getByText("This device", { exact: true })).toBeVisible()
  expect((await sql("select id from session where id=$1", [otherId])).rows).toHaveLength(0)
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
  const openLive = await holdBack(page, "/api/realtime/events")
  const overtaken = Promise.withResolvers<void>()
  const staleResponse = Promise.withResolvers<void>()
  let reads = 0
  await page.route("**/api/v1/messaging/read-receipts", async (route) => {
    if (route.request().method() !== "GET") return route.continue()
    const ordinal = ++reads
    const response = await route.fetch()
    if (ordinal > 1) {
      staleResponse.resolve()
      await overtaken.promise
    }
    // The app may have given up on the read by now.
    await route.fulfill({ response }).catch(() => {})
  })
  try {
    await page.goto("/me/settings")
    const receipts = page.getByRole("switch", { name: "Share and see read receipts" })
    await expect(receipts).toBeChecked()
    // Make the initial SSE reset happen after the settings read, not before it has mounted.
    openLive()
    await staleResponse.promise
    await receipts.click()
    await expect(receipts).not.toBeChecked()
    overtaken.resolve()
    await page.waitForLoadState("networkidle", { timeout: 1_000 }).catch(() => {})
    await expect(receipts).not.toBeChecked()
  } finally {
    openLive()
    overtaken.resolve()
  }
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
    let permission: NotificationPermission = localStorage.getItem(subscribed) ? "granted" : "default"
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => permission })
    Notification.requestPermission = async () => {
      localStorage.setItem(
        "journey-push-prompts",
        String(Number(localStorage.getItem("journey-push-prompts") ?? 0) + 1)
      )
      permission = (localStorage.getItem("journey-push-answer") ?? "granted") as NotificationPermission
      return permission
    }
  }, subscription)
}

test("Notifications opens while unrelated settings reads are held and warms choices before permission", async ({
  page,
  users
}) => {
  const member = await users.create("Warm notifications")
  const endpoint = `https://fcm.googleapis.com/fcm/send/journey-${crypto.randomUUID()}`
  await stubPushManager(page, {
    endpoint,
    p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
    auth: randomBytes(16).toString("base64url")
  })
  const releaseProfile = await holdBack(page, "/api/v1/messaging/read-receipts")
  const preferencesReady = Promise.withResolvers<void>()
  const preferencePath = "/api/v1/account/notification-preferences"
  let preferenceReads = 0
  await page.route(
    (url) => url.pathname === preferencePath,
    async (route) => {
      if (route.request().method() === "GET") {
        preferenceReads++
        await preferencesReady.promise
      }
      await route.continue()
    }
  )
  try {
    await signIn(page, member)
    // Idle navigation warming starts the preferences read even though this browser has no subscription.
    await expect.poll(() => preferenceReads).toBe(1)
    expect(await page.evaluate(() => localStorage.getItem("journey-push-prompts"))).toBeNull()
    expect(await page.evaluate(() => localStorage.getItem("journey-push-subscribed"))).toBeNull()
    await page.getByRole("button", { name: "My account" }).click()
    await page.getByRole("link", { name: "Enable notifications" }).click()
    await expect(page).toHaveURL(/\/me\/settings\?tab=notifications$/)
    await expect(page.getByRole("tab", { name: "Notifications" })).toHaveAttribute("aria-selected", "true")
    await expect(page.getByRole("heading", { name: "Account settings" })).toBeVisible()
    await expect(page.getByText("Receive updates from CSK Hub, even when the app is not open.")).toBeVisible()
    await expect(page.locator("[data-reveal-motion]")).not.toHaveCount(0)
    await expect(page.locator('main [data-slot="skeleton"]')).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem("journey-push-prompts"))).toBeNull()
    expect((await sql("select user_id from push_subscription where endpoint=$1", [endpoint])).rows).toEqual([])
    await page.getByRole("button", { name: "Enable notifications" }).click()
    await expect(page.getByText("Push notifications are enabled on this device.")).toBeVisible()
    // Static copy should not wait for preference values; no unchecked/incorrect switch is shown.
    await expect(page.getByText("New messages and mentions in conversations.")).toBeVisible()
    await expect(page.getByText("New posts and mentions in posts.")).toBeVisible()
    await expect(page.getByRole("switch", { name: "Messages" })).toHaveCount(0)
    await expect(page.getByRole("switch", { name: "Posts" })).toHaveCount(0)
    preferencesReady.resolve()
    await expect(page.getByRole("switch", { name: "Messages" })).toBeChecked()
    await expect(page.getByRole("switch", { name: "Posts" })).toBeChecked()
    expect(preferenceReads).toBe(1)
    expect(await page.evaluate(() => localStorage.getItem("journey-push-prompts"))).toBe("1")
  } finally {
    releaseProfile()
    preferencesReady.resolve()
  }
})

test("notification setup badge, blocked permission, per-account choices and device binding", async ({
  page,
  browser,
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
  await page.goto("/me")
  const settings = page.getByRole("main").getByRole("link", { name: "Account settings", exact: true })
  await expect(settings.locator('[data-slot="notification-attention"]')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem("journey-push-prompts"))).toBeNull()
  await settings.click()
  await expect(page).toHaveURL(/\/me\/settings$/)
  await expect(
    page.getByRole("tab", { name: "Notifications" }).locator('[data-slot="notification-attention"]')
  ).toBeVisible()
  await page.getByRole("button", { name: "My account" }).click()
  await page.getByRole("link", { name: "Enable notifications" }).click()
  await expect(page).toHaveURL(/\/me\/settings\?tab=notifications$/)
  await expect(page.getByRole("tab", { name: "Notifications" })).toHaveAttribute("aria-selected", "true")
  const messages = page.getByRole("switch", { name: "Messages" })
  const posts = page.getByRole("switch", { name: "Posts" })
  await expect(messages).toHaveCount(0)
  await expect(posts).toHaveCount(0)
  const enable = page.getByRole("button", { name: "Enable notifications" })
  const enabled = page.getByRole("main").getByText("Push notifications are enabled on this device.").first()
  const disabled = page.getByRole("main").getByText("Push notifications are disabled on this device.").first()

  await page.evaluate(() => localStorage.setItem("journey-push-answer", "denied"))
  await enable.click()
  await expect(page.getByText(/Notifications were not allowed/)).toBeVisible()
  await expect(page.getByText(/Notifications are blocked for this site/)).toBeVisible()
  await expect(enable).toHaveCount(0)
  expect(await bindings()).toEqual([])

  // A reload is the member allowing notifications again in the browser's settings.
  await page.evaluate(() => localStorage.removeItem("journey-push-answer"))
  await page.reload()
  await expect(page.getByRole("tab", { name: "Notifications" })).toHaveAttribute("aria-selected", "true")
  await enable.click()
  await expect(enabled).toBeVisible()
  expect(await bindings()).toEqual([{ user_id: keyholder.id }])
  await expect(
    page.getByRole("tab", { name: "Notifications" }).locator('[data-slot="notification-attention"]')
  ).toHaveCount(0)
  await expect(messages).toBeChecked()
  await expect(posts).toBeChecked()
  await messages.click()
  await expect(messages).not.toBeChecked()
  await expect(messages).toBeEnabled()
  await expect(posts).toBeChecked()

  const otherContext = await browser.newContext()
  try {
    const otherPage = await otherContext.newPage()
    await stubPushManager(otherPage, {
      endpoint: `https://fcm.googleapis.com/fcm/send/journey-${crypto.randomUUID()}`,
      p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
      auth: randomBytes(16).toString("base64url")
    })
    await signIn(otherPage, keyholder)
    await otherPage.goto("/me/settings?tab=notifications")
    await otherPage.getByRole("button", { name: "Enable notifications" }).click()
    const otherMessages = otherPage.getByRole("switch", { name: "Messages" })
    const otherPosts = otherPage.getByRole("switch", { name: "Posts" })
    await expect(otherMessages).not.toBeChecked()
    await expect(otherPosts).toBeChecked()
    await otherPosts.click()
    await expect(otherPosts).not.toBeChecked()
    await expect(otherPosts).toBeEnabled()

    await page.reload()
    await expect(messages).not.toBeChecked()
    await expect(posts).not.toBeChecked()
  } finally {
    await otherContext.close()
  }

  await page.getByRole("button", { name: "Disable notifications" }).click()
  await expect(disabled).toBeVisible()
  await expect(messages).toHaveCount(0)
  expect(await bindings()).toEqual([])

  await enable.click()
  await expect(enabled).toBeVisible()
  await expect(messages).not.toBeChecked()
  await expect(posts).not.toBeChecked()
  await page.getByRole("button", { name: "My account" }).click()
  await page.getByRole("button", { name: "Logout" }).click()
  await expect(page).toHaveURL(/\/login$/)
  expect(await bindings()).toEqual([])
})
