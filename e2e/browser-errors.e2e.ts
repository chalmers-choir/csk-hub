import { expect, test } from "@playwright/test"
import { chooseLocale, submitLogin } from "./support"

test("a signed-out browser sends only a sanitized unexpected error", async ({ page }) => {
  await chooseLocale(page, "en")
  await page.goto("/login")
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible()
  const reports: unknown[] = []
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/browser-errors") reports.push(request.postDataJSON())
  })
  const refused = await submitLogin(page, "unknown-fixture@example.test", "invalid-fixture-password")
  expect(refused.status()).toBe(401)
  const accepted = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/browser-errors")
  await page.evaluate(() => {
    const filename = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src
    if (!filename) throw Error("Expected a built application bundle")
    const unexpected = new TypeError("sensitive-fixture@example.test")
    window.dispatchEvent(
      new PromiseRejectionEvent("unhandledrejection", {
        promise: Promise.resolve(),
        reason: new DOMException("ignored-fixture-secret", "AbortError")
      })
    )
    window.dispatchEvent(
      new ErrorEvent("error", {
        error: unexpected,
        message: unexpected.message,
        filename,
        lineno: 12,
        colno: 34
      })
    )
    window.dispatchEvent(
      new ErrorEvent("error", {
        error: unexpected,
        message: unexpected.message,
        filename,
        lineno: 12,
        colno: 34
      })
    )
  })
  const response = await accepted
  expect(response.status()).toBe(204)
  expect(await response.request().headerValue("cookie")).toBeNull()
  expect(reports).toEqual([{ kind: "TypeError", asset: expect.any(Number), line: 12, column: 34 }])
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible()
})
