import { expect } from "@playwright/test"
import { fixtures, signIn } from "./support"
import { test } from "./user-fixtures"

test("the own-online indicator stays on the avatar when opening and closing its menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, fixtures.author)
  await page.goto("/me")
  const button = page.getByRole("button", { name: "My account", exact: true })
  const panel = page.getByRole("dialog", { name: "My account" })
  const indicator = page.locator("[data-self-online]")
  let lookups = 0
  page.on("request", (request) => {
    if (request.url().endsWith("/presence/lookup")) lookups++
  })
  const checkAnchored = async () => {
    await expect(indicator).toHaveCount(1)
    await expect(indicator).toBeVisible()
    await expect
      .poll(() =>
        indicator.evaluate((dot) => {
          const parent = dot.parentElement?.getBoundingClientRect()
          const bounds = dot.getBoundingClientRect()
          return Boolean(
            parent && Math.abs(parent.right - bounds.right - 2) < 1 && Math.abs(parent.bottom - bounds.bottom - 2) < 1
          )
        })
      )
      .toBe(true)
  }
  await expect(button.locator("[data-self-online]")).toBeVisible()
  await expect(button).toHaveAccessibleDescription("Online")
  await checkAnchored()
  await button.click()
  await expect(panel.locator("[data-self-online]")).toBeVisible()
  await expect(panel).toHaveAccessibleDescription("Online")
  await checkAnchored()
  await page.context().setOffline(true)
  await expect(panel.locator("[data-self-online]")).toHaveCount(0)
  await expect(panel).not.toHaveAttribute("aria-description", "Online")
  await page.context().setOffline(false)
  await checkAnchored()
  // Escape and a tap outside use the same reverse avatar morph.
  await page.keyboard.press("Escape")
  await expect(button.locator("[data-self-online]")).toBeVisible()
  await checkAnchored()
  await button.click()
  await expect(panel).toBeVisible()
  await page.mouse.click(370, 600)
  await expect(button.locator("[data-self-online]")).toBeVisible()
  await checkAnchored()
  expect(lookups).toBe(0)
})

test("members can see who is online but only an Admin sees the last sign-in", async ({ page, browser, users }) => {
  test.skip(!process.env.REDIS_URL && !process.env.E2E_STACK, "Online presence needs Redis.")
  const member = await users.create("Online Olivia")
  const device = await browser.newContext()
  try {
    const phone = await device.newPage()
    await phone.setViewportSize({ width: 390, height: 844 })
    const heartbeat = phone.waitForResponse(
      (response) => response.url().endsWith("/api/realtime/presence") && response.ok()
    )
    await signIn(phone, member)
    await heartbeat
    let ownLookups = 0
    phone.on("request", (request) => {
      if (request.url().endsWith("/presence/lookup")) ownLookups++
    })
    await phone.goto("/me")
    await expect(phone.getByRole("heading", { name: member.name, exact: true })).toBeVisible()
    await expect(phone.getByRole("main").getByRole("img", { name: "Online", exact: true })).toHaveCount(0)
    const avatar = phone.getByRole("button", { name: "My account", exact: true })
    const dot = avatar.locator("[data-self-online]")
    await expect(dot).toBeVisible()
    await expect(dot).toHaveCSS("width", "10px")
    await expect(dot).toHaveCSS("height", "10px")
    await expect(avatar).toHaveAccessibleDescription("Online")
    await device.setOffline(true)
    await expect(avatar.locator("[data-self-online]")).toHaveCount(0)
    await expect(avatar).not.toHaveAttribute("aria-description", "Online")
    await device.setOffline(false)
    await expect(avatar.locator("[data-self-online]")).toBeVisible()
    await avatar.click()
    await expect(phone.getByRole("dialog", { name: "My account" })).toBeVisible()
    await phone.keyboard.press("Escape")
    await expect(avatar).toBeVisible()
    expect(ownLookups).toBe(0)
    expect((await phone.request.get("/api/v1/users")).status()).toBe(403)

    await signIn(page, fixtures.admin)
    const online = page.getByRole("img", { name: "Online", exact: true })
    await page.goto(`/members/${member.id}`)
    await expect(online).toBeVisible()
    await page.getByRole("button", { name: "Message" }).click()
    const dialog = page.getByRole("dialog")
    await dialog.getByRole("button", { name: "Start conversation" }).click()
    await expect(page).toHaveURL(/\/messages\/[0-9a-f-]+$/)
    await page.getByLabel("Message", { exact: true }).fill("Are you there?")
    await page.getByRole("button", { name: "Send message" }).click()
    await expect(
      page.getByRole("list", { name: "Conversations" }).getByRole("listitem").filter({ has: online })
    ).toHaveText(new RegExp(member.name))
    await expect(page.locator("section[data-full-screen]").getByRole("img", { name: "Online" })).toBeVisible()

    await page.goto("/admin/users")
    const row = page.getByRole("row").filter({ hasText: member.email })
    await expect(row).toBeVisible()
    await expect(row).not.toContainText(/Never signed in|Unknown/)
    await expect(page.getByRole("columnheader", { name: "Last sign-in" })).toBeVisible()

    await phone.getByRole("button", { name: "My account" }).click()
    await phone.getByRole("button", { name: "Logout" }).click()
    await expect(phone).toHaveURL(/\/login/)
    const lookup = page.waitForResponse((response) => response.url().endsWith("/presence/lookup"))
    await page.goto(`/members/${member.id}`)
    await lookup
    await expect(online).toBeHidden()
  } finally {
    await device.close()
  }
})
