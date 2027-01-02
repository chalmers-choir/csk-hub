import { expect, type Locator } from "@playwright/test"
import { chooseLocale, signIn } from "./support"
import { test } from "./user-fixtures"

const buttonScale = (button: Locator) =>
  button.evaluate((element) => {
    const scale = getComputedStyle(element).scale
    return scale === "none" ? 1 : Number.parseFloat(scale)
  })

test("press and selection feedback are subtle, keyboard accessible and respect reduced motion", async ({ page }) => {
  await chooseLocale(page, "en")
  await page.goto("/login")
  const checkbox = page.getByRole("checkbox", { name: "Keep me signed in" })
  const indicator = checkbox.locator('[data-slot="checkbox-indicator"]')
  const button = page.getByRole("button", { name: "Sign in", exact: true })

  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" })
    await expect(checkbox).toBeChecked()
    await expect(indicator).toHaveCSS("opacity", "1")
    await expect(checkbox.locator("[data-starting-style]")).toHaveCount(0)
    await checkbox.focus()
    await checkbox.press("Space")
    await expect(checkbox).not.toBeChecked()
    await expect(indicator).toHaveCount(0)
    await checkbox.press("Space")
    await expect(checkbox).toBeChecked()
    await expect(checkbox).toBeFocused()
    if (reduced) await expect(indicator).toHaveCSS("transition-duration", "0s")
    else {
      await expect(indicator).toHaveCSS("transition-property", "opacity, scale")
      await expect(indicator).toHaveCSS("opacity", "1")
    }
    await button.hover()
    await page.mouse.down()
    try {
      if (reduced) expect(await buttonScale(button)).toBe(1)
      else await expect.poll(() => buttonScale(button)).toBeLessThan(0.999)
    } finally {
      // Releasing over empty space leaves the sign-in form untouched.
      await page.mouse.move(0, 0)
      await page.mouse.up()
    }
    await expect.poll(() => buttonScale(button)).toBe(1)
    await expect(page).toHaveURL(/\/login$/)
  }
})

test("a dialog uses short opacity and scale transitions and restores focus on close", async ({ page, users }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, await users.create("Dialog motion"))
  await page.goto("/messages")
  const trigger = page.getByRole("button", { name: "Start a conversation", exact: true })
  const popup = page.getByRole("dialog")
  for (const reduced of [false, true]) {
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" })
    await trigger.focus()
    await trigger.press("Enter")
    await expect(popup).toBeVisible()
    if (reduced) await expect(popup).toHaveCSS("transition-duration", "0s")
    else await expect(popup).toHaveCSS("transition-property", "opacity, scale")
    await expect(popup).toHaveCSS("opacity", "1")
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
    await expect(trigger).toBeFocused()
  }
})
