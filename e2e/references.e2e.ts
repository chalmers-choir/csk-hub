import { expect, test } from "@playwright/test"
import { fixtures, signIn } from "./support"

test("keyboard selection inserts a stable profile link into a Post", async ({ page }) => {
  const { alto, tenor } = fixtures
  await signIn(page, alto)
  await page.goto("/news/new?publisher=personal")
  const body = page.getByRole("textbox", { name: "Post" })
  await body.click()
  await page.keyboard.type("@" + tenor.username)
  const choice = page.getByRole("option", { name: new RegExp(tenor.username) })
  await expect(choice).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(body.locator("a")).toHaveAttribute("href", "/members/" + tenor.id + "#mention")
  await expect(body.locator("[data-mention]")).toHaveAttribute("data-mention", tenor.name)
})

test("phone picker only offers the other participant and the sent mention opens their profile", async ({ page }) => {
  const { alto, tenor } = fixtures
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)
  await page.goto("/members/" + tenor.id)
  await page.getByRole("button", { name: "Message" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("First message").fill("@")
  const options = dialog.getByRole("listbox", { name: "Mention a member" }).getByRole("option")
  await expect(options).toHaveCount(1)
  await expect(options).toHaveText(tenor.name)
  await options.click()
  await dialog.getByRole("button", { name: "Send message" }).click()
  const link = page.getByRole("link", { name: "@" + tenor.name })
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(new RegExp("/members/" + tenor.id + "$"))
})
