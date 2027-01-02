import { expect } from "@playwright/test"
import { fixtures, signIn } from "./support"
import { test } from "./user-fixtures"

test("calendar and directory filters reveal gently, and respect reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await signIn(page, fixtures.alto)
  for (const { path, role, name, slot, popupRole } of [
    { path: "/events", role: "button", name: "Type", slot: "dropdown-menu-content", popupRole: "menu" },
    { path: "/members", role: "combobox", name: "Filter by section", slot: "select-content", popupRole: "listbox" }
  ] as const) {
    await page.goto(path)
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await page.evaluate((slot) => {
      const transitions: string[] = []
      Object.assign(window, { popupTransitions: transitions })
      document.addEventListener("transitionrun", (event) => {
        if (event.target instanceof HTMLElement && event.target.dataset.slot === slot)
          transitions.push(event.propertyName)
      })
    }, slot)
    const trigger = page.getByRole(role, { name, exact: true })
    const popup = page.locator(`[data-slot="${slot}"]`)
    await trigger.click()
    await expect(page.getByRole(popupRole)).toBeVisible()
    await expect(popup).toBeVisible()
    await expect(popup).toHaveCSS("transition-property", "opacity, scale")
    await expect(popup).toHaveCSS("backdrop-filter", "none")
    await expect
      .poll(() => page.evaluate(() => (window as Window & { popupTransitions?: string[] }).popupTransitions))
      .toContain("scale")
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()

    await page.emulateMedia({ reducedMotion: "reduce" })
    await trigger.click()
    await expect(page.getByRole(popupRole)).toBeVisible()
    await expect(popup).toBeVisible()
    await expect(popup).toHaveCSS("transition-duration", "0s")
    await page.keyboard.press("Escape")
    await expect(popup).toBeHidden()
  }
})
