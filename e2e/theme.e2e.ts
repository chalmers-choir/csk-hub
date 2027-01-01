import { expect, type Page, test } from "@playwright/test"
import { chooseLocale } from "./support"

/** Records the theme the start-up indicator is first shown in, before anything paints. */
async function recordStartupTheme(page: Page) {
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const startup = document.querySelector(".startup")
      if (!startup) return
      document.documentElement.dataset.startupStyle = document.documentElement.dataset.style
      document.documentElement.dataset.startupDark = String(document.documentElement.classList.contains("dark"))
      document.documentElement.dataset.startupBackground = getComputedStyle(startup).backgroundColor
      document.documentElement.dataset.startupRootBackground = getComputedStyle(
        document.documentElement
      ).backgroundColor
      observer.disconnect()
    })
    observer.observe(document, { childList: true, subtree: true })
  })
}

async function chooseTheme(page: Page, theme: "Light" | "Dark" | "System") {
  await page.getByRole("combobox", { name: "Theme" }).click()
  await page.getByRole("option", { name: theme }).click()
}

test("a dark choice is shown from the first paint while the system prefers light", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await chooseLocale(page, "en")
  await page.goto("/login")
  await chooseTheme(page, "Dark")
  await expect(page.locator("html")).toHaveClass(/\bdark\b/)

  await recordStartupTheme(page)
  await page.reload()
  const html = page.locator("html")
  await expect(html).toHaveAttribute("data-startup-dark", "true")
  await expect(html).toHaveAttribute("data-startup-background", "oklch(0.235 0.008 65)")
  await expect(html).toHaveAttribute("data-startup-root-background", "oklch(0.235 0.008 65)")
  await expect(html).toHaveCSS("color-scheme", "dark")
  await expect(page.getByRole("combobox", { name: "Theme" })).toHaveText("Dark")
})

test("the system choice follows the system setting while the app is open", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await chooseLocale(page, "en")
  await page.goto("/login")
  await chooseTheme(page, "System")
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/)

  await page.emulateMedia({ colorScheme: "dark" })
  await expect(page.locator("html")).toHaveClass(/\bdark\b/)
  await page.emulateMedia({ colorScheme: "light" })
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/)
})

test("a saved visual style is applied before startup and remains independent of dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await chooseLocale(page, "en")
  await page.addInitScript(() => localStorage.setItem("hub-style", "retro"))
  await recordStartupTheme(page)
  await page.goto("/login")
  const html = page.locator("html")
  await expect(html).toHaveAttribute("data-startup-style", "retro")
  await expect(html).toHaveAttribute("data-style", "retro")
  await expect(html).toHaveCSS("background-color", "rgb(216, 233, 255)")
  await chooseTheme(page, "Dark")
  await expect(html).toHaveClass(/\bdark\b/)
  await expect(html).toHaveAttribute("data-style", "retro")
  await expect(html).toHaveCSS("background-color", "rgb(18, 28, 51)")
})
