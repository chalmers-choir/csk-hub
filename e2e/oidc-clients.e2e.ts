import { expect, test } from "@playwright/test"
import { fixtures, signIn } from "./support"

test("an Admin creates and edits a Login Client from the OIDC clients page", async ({ page }) => {
  const name = `Workshop app ${crypto.randomUUID().slice(0, 8)}`
  const callback = "https://workshop.example.test/callback"
  await signIn(page, fixtures.admin)
  await page.goto("/admin/oidc-clients")
  await expect(page.getByText(/\/api\/auth\/\.well-known\/openid-configuration/)).toBeVisible()

  await page.getByRole("button", { name: "Create client" }).click()
  const create = page.getByRole("dialog", { name: "Create client" })
  await create.getByLabel("Name", { exact: true }).fill(name)
  await create.getByLabel("Redirect URLs", { exact: true }).fill(callback)
  await create.getByRole("button", { name: "Save", exact: true }).click()
  const credentials = page.getByRole("dialog", { name: "Client credentials" })
  await expect(credentials.getByLabel("Client ID")).not.toHaveValue("")
  await page.keyboard.press("Escape")

  const card = page.locator("[data-slot=card]").filter({ has: page.getByText(name, { exact: true }) })
  await card.getByRole("button", { name: "Edit client" }).click()
  const edit = page.getByRole("dialog", { name: "Edit client" })
  const newName = `${name} updated`
  const updatedCallback = "https://workshop.example.test/new-callback"
  await edit.getByLabel("Name", { exact: true }).fill(newName)
  await edit.getByLabel("Redirect URLs", { exact: true }).fill(updatedCallback)
  await edit.getByRole("checkbox", { name: /Refresh the choir website/ }).check()
  await edit.getByRole("button", { name: "Save", exact: true }).click()
  await expect(edit).toBeHidden()
  await page.reload()
  const edited = page.locator("[data-slot=card]").filter({ has: page.getByText(newName, { exact: true }) })
  await expect(edited.getByText(updatedCallback, { exact: true })).toBeVisible()
  await edited.getByRole("button", { name: "Edit client" }).click()
  await expect(edit.getByRole("checkbox", { name: /Refresh the choir website/ })).toBeChecked()
})
