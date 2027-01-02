import { expect, type Locator, type Page } from "@playwright/test"
import { signIn } from "./support"
import { test } from "./user-fixtures"

async function start(page: Page) {
  await page.getByRole("button", { name: "Start a conversation" }).click()
  const dialog = page.getByRole("dialog", { name: "New conversation" })
  await expect(dialog).toBeVisible()
  return dialog
}

async function pick(dialog: Locator, member: { username: string }) {
  await dialog.getByLabel("Search members").fill(`@${member.username}`)
  await dialog.getByRole("button", { name: new RegExp(member.username) }).click()
}

test("a phone starts a chat from the recipient picker, reopens it without a write, then creates a named group", async ({
  page,
  users
}) => {
  const stamp = crypto.randomUUID().slice(0, 8)
  const sender = await users.create(`Sender ${stamp}`)
  const first = await users.create(`First ${stamp}`)
  const second = await users.create(`Second ${stamp}`)
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, sender)
  await page.goto("/messages")

  const dialog = await start(page)
  await expect(dialog).toBeInViewport()
  const search = dialog.getByLabel("Search members")
  await search.fill(sender.username)
  await expect(dialog.getByText("No active members match that search.")).toBeVisible()

  // Find by real name, pick with the keyboard, and keep the recipient visibly selected.
  await search.fill(first.name)
  const result = dialog.getByRole("button", { name: new RegExp(first.username) })
  await expect(result).toBeVisible()
  await expect(result.locator('[data-slot="avatar"]')).toBeVisible()
  await search.press("ArrowDown")
  await expect(result).toBeFocused()
  await result.press("Enter")
  const selected = dialog.getByRole("list", { name: "Selected members" })
  await expect(selected.getByRole("button", { name: `Remove ${first.name} from selection` })).toBeVisible()
  await expect(dialog.getByLabel("Group name")).toHaveCount(0)
  await expect(dialog.getByRole("button", { name: "Start conversation" })).toBeEnabled()

  // An already-selected recipient is not offered again, and adding another switches to group creation.
  await search.fill(first.username)
  await expect(dialog.getByText("No active members match that search.")).toBeVisible()
  await pick(dialog, second)
  await expect(dialog.getByLabel("Group name")).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Start conversation" })).toBeDisabled()
  await expect(dialog.getByLabel("First message")).toHaveCount(0)
  await selected.getByRole("button", { name: `Remove ${second.name} from selection` }).click()

  const opening = `Hello ${stamp}`
  await expect(dialog.getByLabel("First message")).toHaveCount(0)
  await dialog.getByRole("button", { name: "Start conversation" }).click()
  await expect(page).toHaveURL(/\/messages\/[0-9a-f-]+$/)
  const direct = new URL(page.url()).pathname
  await expect(page.getByText("No messages yet.")).toBeVisible()
  await page.getByLabel("Message", { exact: true }).fill(opening)
  const sent = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith(`/conversations/${direct.split("/").at(-1)}/messages`)
  )
  await page.getByRole("button", { name: "Send message" }).click()
  expect((await sent).ok()).toBe(true)
  await expect(page.locator('[data-slot="message"]').getByText(opening, { exact: true })).toBeVisible()

  await page.goto("/messages")
  await start(page)
  let writes = 0
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/conversations") writes++
  })
  await dialog.getByRole("list", { name: "Recent conversations" }).getByRole("button", { name: first.name }).click()
  await dialog.getByRole("button", { name: "Start conversation" }).click()
  await expect(page).toHaveURL(new RegExp(`${direct}$`))
  await expect(page.locator('[data-slot="message"]').getByText(opening, { exact: true })).toBeVisible()
  expect(writes).toBe(0)

  await page.goto("/messages")
  await start(page)
  await pick(dialog, first)
  await pick(dialog, second)
  const group = `Group ${stamp}`
  await dialog.getByLabel("Group name").fill(group)
  await dialog.getByRole("button", { name: "Start conversation" }).click()
  await expect(page.getByRole("heading", { level: 2, name: group })).toBeVisible()
  expect(new URL(page.url()).pathname).not.toBe(direct)
  expect(writes).toBe(1)
})
