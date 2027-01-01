import { expect } from "@playwright/test"
import { fixtures, signIn } from "./support"
import { test } from "./user-fixtures"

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
    expect((await phone.request.get("/api/v1/users")).status()).toBe(403)

    await signIn(page, fixtures.admin)
    await page.goto(`/members/${member.id}`)
    await expect(page.getByRole("img", { name: "Online", exact: true })).toBeVisible()
    await page.goto("/admin/users")
    const row = page.getByRole("row").filter({ hasText: member.email })
    await expect(row).toBeVisible()
    await expect(row).not.toContainText("No recorded sign-in")
    await expect(page.getByRole("columnheader", { name: "Last sign-in" })).toBeVisible()
  } finally {
    await device.close()
  }
})
