import { expect, test } from "@playwright/test"
import { fixtures, signIn } from "./support"

test("shell breadcrumbs align with narrow and wide pages on phone and desktop", async ({ page }) => {
  await signIn(page, fixtures.admin)
  const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" })
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 }
  ]) {
    await page.setViewportSize(viewport)
    for (const [path, title] of [
      ["/me/settings", "Account settings"],
      ["/admin/all-events", "All Events"],
      ["/admin/users", "Members"],
      ["/admin/all-posts", "All Posts"]
    ]) {
      await page.goto(path)
      const heading = page.getByRole("heading", { name: title, level: 1, exact: true })
      await expect(async () => {
        await expect(heading).toBeVisible()
        await expect(breadcrumb).toHaveCount(1)
        const crumb = await breadcrumb.locator("ol").boundingBox()
        const header = await heading.boundingBox()
        if (!crumb || !header) throw new Error("Missing breadcrumb or heading bounds")
        expect(Math.abs(crumb.x - header.x)).toBeLessThan(2)
        expect(crumb.y + crumb.height).toBeLessThanOrEqual(header.y)
      }).toPass({ timeout: 5_000 })
      if (process.env.BREADCRUMB_SCREENSHOTS) {
        await page.screenshot({
          path: `${process.env.BREADCRUMB_SCREENSHOTS}/${path.replaceAll("/", "-")}-${viewport.width}.png`
        })
      }
    }
    for (const path of ["/", "/events", "/news", "/messages", "/admin"]) {
      await page.goto(path)
      await expect(page.getByRole("main")).toBeVisible()
      await expect(breadcrumb).toHaveCount(0)
    }
  }
})
