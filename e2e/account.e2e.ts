import { expect } from "@playwright/test"
import { chooseLocale, fixtures, mark, marker, primaryNavigation, signIn, sql, submitLogin } from "./support"
import { totp } from "./totp"
import { test } from "./user-fixtures"

function invitationLink(token: string, email: string) {
  const redirect = `/reset-password?email=${encodeURIComponent(email)}`
  return `/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent(redirect)}`
}

test("Support links to its sections and account recovery on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await chooseLocale(page, "en")
  await page.goto("/support")

  await expect(page.getByRole("heading", { level: 1, name: "Support" })).toBeVisible()
  await expect(page.locator("header[data-navigation]")).toHaveCount(0)
  await expect(page.getByRole("link", { name: "webmaster@choir.chs.chalmers.se" })).toHaveAttribute(
    "href",
    "mailto:webmaster@choir.chs.chalmers.se"
  )
  const contents = page.getByRole("navigation", { name: "On this page" })
  await contents.getByRole("link", { name: "Install CSK Hub" }).click()
  await expect(page).toHaveURL(/\/support#install$/)
  await expect(page.getByRole("heading", { name: "iPhone and iPad (Safari)" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Android (Chrome)" })).toBeVisible()
  await contents.getByRole("link", { name: "Enable notifications" }).click()
  await expect(page).toHaveURL(/\/support#notifications$/)
  await expect(page.getByRole("link", { name: "Settings", exact: true })).toHaveAttribute("href", "/me/settings")
  await expect(page.getByText("Choose Send test to confirm notifications work.")).toBeVisible()
  await contents.getByRole("link", { name: "Trouble signing in?" }).click()
  await expect(page).toHaveURL(/\/support#sign-in-help$/)
  await expect(page.getByRole("heading", { name: "Trouble signing in?" })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)

  await page.getByRole("link", { name: "Reset password" }).click()
  await expect(page).toHaveURL(/\/forgot-password$/)
})

test("the privacy policy switches to a shareable technical erasure reference on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await chooseLocale(page, "en")
  await page.goto("/privacy")

  const switcher = page.getByRole("navigation", { name: "Privacy policy view" })
  await expect(switcher.getByRole("link", { name: "Plain-language policy" })).toHaveAttribute("aria-current", "page")
  await expect(page.getByRole("heading", { name: "Comments, replies and reactions", exact: true })).toBeVisible()
  await expect(page.getByText(/Personal ownership of a post or event does not grant that authority/)).toBeVisible()
  await switcher.getByRole("link", { name: "Technical erasure reference" }).click()
  await expect(page).toHaveURL(/\/privacy\?view=technical$/)
  await expect(page.getByRole("heading", { level: 1, name: "Account erasure reference" })).toBeVisible()
  await expect(switcher.getByRole("link", { name: "Technical erasure reference" })).toHaveAttribute(
    "aria-current",
    "page"
  )
  await page.getByRole("link", { name: "Records retained with account links removed" }).click()
  await expect(page).toHaveURL(/\/privacy\?view=technical#retained$/)
  await page.reload()
  await expect(page.getByText("Posts and drafts", { exact: true })).toBeVisible()
  await expect(page.getByText("Comments and replies", { exact: true })).toBeVisible()
  await expect(page.getByText("comment_reaction", { exact: true })).toBeVisible()
  await expect(page.getByText("post_reaction", { exact: true })).toBeVisible()
  await expect(page.getByText("message_reaction", { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)

  await switcher.getByRole("link", { name: "Plain-language policy" }).click()
  await expect(page).toHaveURL(/\/privacy$/)
  await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible()
})

for (const { link, address } of [
  { link: "Support", address: "/support" },
  { link: "Privacy policy", address: "/privacy" }
]) {
  test(`Home opens ${address} in the existing signed-in shell`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" })
    await page.addInitScript(() => localStorage.setItem("theme", "dark"))
    await signIn(page, fixtures.alto)
    await expect(page.locator("html")).toHaveClass(/\bdark\b/)
    const header = page.locator("header[data-navigation]")
    await expect(primaryNavigation(page)).toBeVisible()
    await header.evaluate((element) => element.setAttribute("data-test-shell", "same"))
    await mark(page)
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(
      (url) => /^\/assets\/InformationPage-.*\.js$/.test(url.pathname),
      async (route) => {
        await held
        await route.continue()
      }
    )
    try {
      await page.getByRole("link", { name: link, exact: true }).click()
      await expect(header).toBeVisible()
      await expect(header).toHaveAttribute("data-test-shell", "same")
    } finally {
      release()
    }
    await expect(page.getByRole("heading", { level: 1, name: link })).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`${address}$`))
    await expect(page.locator("html")).toHaveClass(/\bdark\b/)
    await expect(header).toHaveAttribute("data-test-shell", "same")
    expect(await marker(page)).toBe("same document")
    expect(page.context().pages()).toHaveLength(1)

    await page.getByRole("link", { name: "Go to the start page" }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(header).toHaveAttribute("data-test-shell", "same")
    expect(await marker(page)).toBe("same document")

    // A direct visit or reload while signed in still has the normal app navigation.
    await page.goto(address)
    await expect(header).toBeVisible()
    await expect(page.getByRole("link", { name: "Go to the start page" })).toBeVisible()
  })
}

test("the built app offers no demo sign-in", async ({ page }) => {
  await chooseLocale(page, "en")
  await page.goto("/login")
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Local development" })).toHaveCount(0)
})

test("an installed browser with a revoked session cookie returns to sign-in after reload", async ({ page, users }) => {
  const member = await users.create("Revoked member")
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, member)
  await page.goto("/me")
  await expect(page.getByRole("heading", { level: 1, name: member.name })).toBeVisible()
  await sql("delete from session where user_id=$1", [member.id])

  await page.reload()
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fme$/)
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible()
  await expect(page.locator("header[data-navigation]")).toHaveCount(0)
  await submitLogin(page, member.email)
  await expect(page.getByRole("heading", { level: 1, name: member.name })).toBeVisible()
})

test("a definitive startup session 401 reaches sign-in instead of a route error", async ({ page }) => {
  await chooseLocale(page, "en")
  await page.route("**/api/auth/get-session?*", (route) =>
    route.fulfill({ status: 401, json: { code: "FAILED_TO_GET_SESSION" } })
  )
  await page.goto("/me")
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fme$/)
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible()
  await expect(page.locator("header[data-navigation]")).toHaveCount(0)
})

test("a temporary session lookup failure offers sign-in and recovers without loading protected data", async ({
  page,
  users
}) => {
  test.setTimeout(60_000)
  const member = await users.create("Recovery member")
  await chooseLocale(page, "en")
  await page.setViewportSize({ width: 390, height: 844 })
  let unavailable = true
  let lookups = 0
  await page.route("**/api/auth/get-session?*", (route) => {
    lookups++
    return unavailable ? route.fulfill({ status: 503, json: { code: "FAILED_TO_GET_SESSION" } }) : route.continue()
  })
  await page.goto("/me")
  await expect(page.getByRole("heading", { name: "Unable to check your session" })).toBeVisible()
  await expect(page.locator("header[data-navigation]")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Try again" })).toBeEnabled()
  const beforeSignIn = lookups
  await page.getByRole("link", { name: "Go to sign-in" }).click()
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fme$/)
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible()
  expect(lookups - beforeSignIn).toBeLessThanOrEqual(1)
  await expect(page.locator("header[data-navigation]")).toHaveCount(0)

  unavailable = false
  await submitLogin(page, member.email)
  await expect(page.getByRole("heading", { level: 1, name: member.name })).toBeVisible()
})

test("a member with an authenticator app completes sign-in with its code", async ({ page, users }) => {
  const secure = await users.withTotp("Secure Sam")
  await chooseLocale(page, "en")
  await page.goto("/login")
  await submitLogin(page, secure.email)

  await expect(page).toHaveURL(/\/two-factor/)
  await page.getByLabel("Security code").fill(totp(secure.totpSecret))
  await page.getByRole("button", { name: "Verify", exact: true }).click()

  await expect(page.getByRole("heading", { level: 1, name: `Hi ${secure.name.split(" ")[0]}` })).toBeVisible()
})

test("an invited member activates their account from a valid link", async ({ page, users }) => {
  const invitee = await users.create("Invited Ines", { invited: true })
  await chooseLocale(page, "en")
  const token = await users.storeEmailToken((token) => `reset-password:${token}`, invitee.id)
  await page.goto(invitationLink(token, invitee.email))
  await expect(page).toHaveURL(/\/reset-password\?/)
  await page.getByLabel("New password", { exact: true }).fill("activated-password")
  await page.getByLabel("Confirm new password").fill("activated-password")

  const policyOpened = page.waitForEvent("popup")
  await page.getByRole("link", { name: "Privacy policy" }).click()
  const policy = await policyOpened
  try {
    await policy.setViewportSize({ width: 375, height: 812 })
    await expect(policy.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible()
    await policy.getByRole("link", { name: "What account erasure removes" }).click()
    await expect(policy).toHaveURL(/\/privacy#erasure$/)
    await expect(policy.getByRole("heading", { name: "What account erasure removes" })).toBeInViewport()
    expect(await policy.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  } finally {
    await policy.close()
  }
  await expect(page.getByLabel("New password", { exact: true })).toHaveValue("activated-password")
  await page.getByRole("button", { name: "Update password" }).click()
  const landing = page.getByRole("heading", { level: 1, name: `Hi ${invitee.name.split(" ")[0]}` })
  await expect(landing).toBeVisible()
})

test("an expired invitation link explains itself and offers a fresh link", async ({ page, users }) => {
  const invitee = await users.create("Invited Ines", { invited: true })
  await chooseLocale(page, "en")
  const token = await users.storeEmailToken((token) => `reset-password:${token}`, invitee.id, "-1 hour")
  await page.goto(invitationLink(token, invitee.email))
  await expect(page).toHaveURL(/\/reset-password\?/)
  await expect(page.getByText("This reset link is invalid or has expired. Request a new one below.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Send reset link" })).toBeVisible()
})

test("a member resets a forgotten password from the emailed link and is signed in", async ({ page, users }) => {
  const forgetful = await users.create("Forgetful Fia")
  await chooseLocale(page, "en")
  const token = await users.storeEmailToken((token) => `reset-password:${token}`, forgetful.id)

  await page.goto(`/reset-password?token=${token}`)
  await page.getByLabel("Email").fill(forgetful.email)
  await page.getByLabel("New password", { exact: true }).fill("a-better-password")
  await page.getByLabel("Confirm new password").fill("a-better-password")
  await page.getByRole("button", { name: "Update password" }).click()

  await expect(page.getByRole("heading", { level: 1, name: `Hi ${forgetful.name.split(" ")[0]}` })).toBeVisible()
})

test("a completed password reset offers sign-in if the session cannot be reloaded", async ({ page, users }) => {
  test.setTimeout(60_000)
  const member = await users.create("Reset Recovery")
  await chooseLocale(page, "en")
  const token = await users.storeEmailToken((token) => `reset-password:${token}`, member.id)
  await page.goto(`/reset-password?token=${token}`)
  await page.getByLabel("Email").fill(member.email)
  await page.getByLabel("New password", { exact: true }).fill("a-better-password")
  await page.getByLabel("Confirm new password").fill("a-better-password")
  await page.route("**/api/auth/get-session?*", (route) =>
    route.fulfill({ status: 503, json: { code: "FAILED_TO_GET_SESSION" } })
  )
  await page.getByRole("button", { name: "Update password" }).click()
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible()
  await expect(page.getByRole("link", { name: /sign in/i })).toBeVisible()
  await expect(page.getByRole("button", { name: "Update password" })).toHaveCount(0)
})

test("requesting a reset link confirms without saying whether the account exists", async ({ page }) => {
  await chooseLocale(page, "en")
  await page.goto("/forgot-password")

  await page.getByLabel("Email").fill("nobody@example.test")
  await page.getByRole("button", { name: "Send reset link" }).click()

  await expect(page.getByText("Check your email")).toBeVisible()
})
