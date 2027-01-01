import { randomUUID } from "node:crypto"
import { expect, test } from "@playwright/test"
import { fixtures, signIn, sql } from "./support"

test("an Admin filters the change log with the shared select", async ({ page }) => {
  const id = randomUUID()
  const member = { id, name: `Log filter ${id}` }
  await sql(`insert into "user" (id, name, email, email_verified) values ($1, $2, $3, true)`, [
    id,
    member.name,
    `${id}@example.test`
  ])
  await signIn(page, fixtures.admin)
  await page.goto("/admin/change-log")
  const filter = page.getByRole("combobox", { name: "Member", exact: true })
  await expect(filter).toHaveAttribute("data-slot", "select-trigger")
  await expect(filter.locator('[data-slot="select-value"]')).toHaveText("Everyone")

  await filter.click()
  await page.getByRole("option", { name: member.name, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/admin/change-log\\?member=${member.id}$`))
  await expect(filter.locator('[data-slot="select-value"]')).toHaveText(member.name)

  await page.reload()
  await expect(filter.locator('[data-slot="select-value"]')).toHaveText(member.name)
  await filter.focus()
  await filter.press("Space")
  await page.getByRole("option", { name: "Everyone", exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/change-log$/)
  await expect(filter.locator('[data-slot="select-value"]')).toHaveText("Everyone")
})

test("an Admin sees access changes and secret rotation in the same log", async ({ page }) => {
  const name = `Logged client ${randomUUID().slice(0, 8)}`
  await signIn(page, fixtures.admin)
  await page.goto("/admin/oidc-clients")
  await page.getByRole("button", { name: "Create client" }).click()
  const create = page.getByRole("dialog", { name: "Create client" })
  await create.getByLabel("Name", { exact: true }).fill(name)
  await create.getByLabel("Redirect URLs", { exact: true }).fill("https://log.example.test/callback")
  await create.getByRole("button", { name: "Save", exact: true }).click()
  const credentials = page.getByRole("dialog", { name: "Client credentials" })
  await expect(credentials.getByLabel("Client ID")).not.toHaveValue("")
  await page.keyboard.press("Escape")
  const card = page.locator("[data-slot=card]").filter({ has: page.getByText(name, { exact: true }) })
  await card.getByRole("button", { name: "Rotate secret" }).click()
  await page.getByRole("alertdialog", { name: "Rotate secret" }).getByRole("button", { name: "Rotate secret" }).click()
  await expect(credentials.getByLabel("Client ID")).not.toHaveValue("")
  const secret = await credentials.getByLabel("Client secret").inputValue()
  expect(secret).not.toBe("")
  await page.keyboard.press("Escape")
  await page.goto("/admin/change-log")
  const entries = page.getByRole("listitem").filter({ has: page.getByText(`Client: ${name}`, { exact: true }) })
  await expect(entries.filter({ hasText: "Client secret rotated" })).toBeVisible()
  await expect(entries.filter({ hasText: "https://log.example.test/callback" })).toBeVisible()
  await expect(page.getByText(secret, { exact: false })).toHaveCount(0)
})
