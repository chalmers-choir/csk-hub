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
