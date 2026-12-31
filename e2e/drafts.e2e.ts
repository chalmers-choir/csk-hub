import { expect } from "@playwright/test"
import { E2E_PASSWORD } from "./fixtures"
import { mark, marker, signIn } from "./support"
import { test } from "./user-fixtures"

for (const [form, path] of [
  ["Post", "/news/new?publisher=personal"],
  ["Event", "/admin/events/new?organiser=unassigned"]
]) {
  test(`an unsaved ${form} follows its owner across account changes in the same tab`, async ({ page, users }) => {
    const first = await users.create("First Author", { role: "admin" })
    const second = await users.create("Second Author", { role: "admin" })
    await signIn(page, first)
    await page.goto(path)

    const title = page.getByLabel("Title", { exact: true })
    const origin = new URL(page.url()).origin

    async function switchAccount(email: string) {
      // Replace the session while the editor stays open, as a sign-in in another tab can do. A
      // sign-in alone swaps the cookie in one step: signing out first would leave a moment with no
      // session, and a read or the activity stream answering 401 then would send this tab to
      // sign-in and close the editor.
      expect(
        (
          await page.request.post("/api/auth/sign-in/email", {
            headers: { origin },
            data: { email, password: E2E_PASSWORD }
          })
        ).ok()
      ).toBe(true)
      await page.evaluate(() => {
        const channel = new BroadcastChannel("csk-hub:session-change")
        channel.postMessage(null)
        channel.close()
      })
    }

    await title.fill("First author's draft")
    await mark(page)
    await switchAccount(second.email)
    await expect(title).toHaveValue("")

    await title.fill("Second author's draft")
    await switchAccount(first.email)
    await expect(title).toHaveValue("First author's draft")
    expect(await marker(page)).toBe("same document")
  })

  test(`sign out with an unsaved ${form} and restore it after signing in`, async ({ page, users }) => {
    const author = await users.create("Draft Author", { role: "admin" })
    await signIn(page, author)
    await page.goto(path)

    const title = page.getByLabel("Title", { exact: true })
    await title.fill("A draft to come back to")
    await page.getByRole("button", { name: "My account" }).click()
    await page.getByRole("button", { name: "Logout" }).click()

    await expect(page).toHaveURL(/\/login$/)
    await signIn(page, author)
    await page.goto(path)
    await expect(title).toHaveValue("A draft to come back to")
  })
}
