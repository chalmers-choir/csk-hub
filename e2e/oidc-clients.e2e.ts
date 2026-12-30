import { expect, test } from "@playwright/test"
import { fixtures, signIn } from "./support"

test("an Admin creates distinct Login and Service Clients and edits each without converting their type", async ({
  page
}) => {
  const name = `Workshop app ${crypto.randomUUID().slice(0, 8)}`
  const callback = "https://workshop.example.test/callback"
  await signIn(page, fixtures.admin)
  await page.goto("/admin/oidc-clients")
  await page.getByText("Discovery URL", { exact: true }).click()
  await expect(page.getByText(/\/api\/auth\/\.well-known\/openid-configuration/)).toBeVisible()

  const scope = `api:workshop.${crypto.randomUUID()}`
  await page.getByRole("button", { name: /API resources/ }).click()
  await page.getByLabel("Name", { exact: true }).fill("Workshop")
  await page.getByLabel("Audience (HTTPS origin)").fill(`https://${crypto.randomUUID()}.example.test`)
  await page.getByLabel("Scopes, one per line").fill(scope)
  await page.getByRole("button", { name: "Register API" }).click()
  await expect(page.getByText(scope, { exact: true })).toBeVisible()
  await page.getByRole("button", { name: /Applications/ }).click()
  await page.getByRole("button", { name: "Create client" }).click()
  const create = page.getByRole("dialog", { name: "Create client" })
  await expect(create.getByRole("button", { name: "Login Client" })).toBeVisible()
  await expect(create.getByRole("button", { name: "Service Client" })).toBeVisible()
  await expect(create.getByRole("button", { name: "Sign-in + service" })).toHaveCount(0)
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
  await expect(edit.getByRole("button", { name: "Service Client" })).toHaveCount(0)
  await expect(edit.getByRole("checkbox", { name: scope })).toHaveCount(0)
  await edit.getByRole("button", { name: "Save", exact: true }).click()
  await expect(edit).toBeHidden()
  await page.reload()
  const edited = page.locator("[data-slot=card]").filter({ has: page.getByText(newName, { exact: true }) })
  await expect(edited.getByText(updatedCallback, { exact: true })).toBeVisible()
  await expect(edited.getByText("Login Client", { exact: true })).toBeVisible()
  await expect(edited.getByText(scope, { exact: true })).toHaveCount(0)

  const serviceName = `${name} service`
  await page.getByRole("button", { name: "Create client" }).click()
  await create.getByRole("button", { name: "Service Client" }).click()
  await create.getByLabel("Name", { exact: true }).fill(serviceName)
  await expect(create.getByLabel("Redirect URLs", { exact: true })).toHaveCount(0)
  await create.getByRole("checkbox", { name: scope }).check()
  await create.getByRole("button", { name: "Save", exact: true }).click()
  await expect(credentials.getByLabel("Client ID")).not.toHaveValue("")
  await page.keyboard.press("Escape")

  const serviceCard = page.locator("[data-slot=card]").filter({ has: page.getByText(serviceName, { exact: true }) })
  await expect(serviceCard.getByText("Service Client", { exact: true })).toBeVisible()
  await serviceCard.getByRole("button", { name: "Edit client" }).click()
  await expect(edit.getByRole("checkbox", { name: scope })).toBeChecked()
  await expect(edit.getByRole("button", { name: "Login Client" })).toHaveCount(0)
  await expect(edit.getByLabel("Redirect URLs", { exact: true })).toHaveCount(0)
})

test("an Admin adding a scope to a registered API gets the existing resource and keeps its grants", async ({
  page
}) => {
  const id = crypto.randomUUID()
  const origin = `https://${id}.example.test`
  const scope = `api:workshop.${id}.read`
  const nextScope = `api:workshop.${id}.diagnostics`
  await signIn(page, fixtures.admin)
  await page.goto("/admin/oidc-clients")
  await page.getByRole("button", { name: /API resources/ }).click()
  await page.getByLabel("Name", { exact: true }).fill("Workshop API")
  await page.getByLabel("Audience (HTTPS origin)").fill(origin)
  await page.getByLabel("Scopes, one per line").fill(scope)
  await page.getByRole("button", { name: "Register API" }).click()
  const resource = page.locator("section").filter({ has: page.getByText(origin, { exact: true }) })
  await expect(resource.getByText(scope, { exact: true })).toBeVisible()
  await expect(page.getByLabel("Scopes, one per line")).toHaveValue("")

  await page.getByLabel("Name", { exact: true }).fill("Workshop diagnostics")
  await page.getByLabel("Audience (HTTPS origin)").fill(origin)
  await page.getByLabel("Scopes, one per line").fill(nextScope)
  await page.getByRole("button", { name: "Register API" }).click()
  const duplicate = page.getByRole("alert").filter({ hasText: "An API with this HTTPS origin is already registered." })
  await expect(duplicate).toBeVisible()
  await duplicate.getByRole("button", { name: "Edit existing API" }).click()
  await expect(page.getByLabel("Audience (HTTPS origin)")).toHaveValue(origin)
  await expect(page.getByLabel("Audience (HTTPS origin)")).not.toBeEditable()
  await expect(page.getByLabel("Scopes, one per line")).toHaveValue(scope)

  await page.getByLabel("Scopes, one per line").fill(nextScope)
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await expect(page.getByRole("alert").filter({ hasText: "Keep the existing scopes and add new ones." })).toBeVisible()
  await page.getByLabel("Scopes, one per line").fill(`${scope}\n${nextScope}`)
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await expect(page.getByRole("button", { name: "Register API", exact: true })).toBeVisible()
  await expect(resource.getByText(scope, { exact: true })).toBeVisible()
  await expect(resource.getByText(nextScope, { exact: true })).toBeVisible()
  await expect(duplicate).toHaveCount(0)
})

test("an Admin explicitly confirms an API audience correction or cancels without changing it", async ({ page }) => {
  const id = crypto.randomUUID()
  const oldOrigin = `https://wrong-${id}.example.test`
  const newOrigin = `https://correct-${id}.example.test`
  const scope = `api:resource.${id}.read`
  await signIn(page, fixtures.admin)
  await page.goto("/admin/oidc-clients")
  await page.getByRole("button", { name: /API resources/ }).click()
  await page.getByLabel("Name", { exact: true }).fill("Correction")
  await page.getByLabel("Audience (HTTPS origin)").fill(oldOrigin)
  await page.getByLabel("Scopes, one per line").fill(scope)
  await page.getByRole("button", { name: "Register API" }).click()
  const resource = page.locator("section").filter({ has: page.getByText(scope, { exact: true }) })
  await resource.getByRole("button", { name: "Edit API" }).click()
  await page.getByRole("button", { name: "Change audience" }).click()
  const dialog = page.getByRole("dialog", { name: "Change audience" })
  const origin = dialog.getByLabel("New audience (HTTPS origin)")
  await origin.fill(newOrigin)
  await expect(dialog.getByText(/Existing client grants will target the new HTTPS origin/)).toBeVisible()
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByLabel("Audience (HTTPS origin)")).toHaveValue(oldOrigin)
  await page.getByRole("button", { name: "Change audience" }).click()
  await origin.fill(`${newOrigin}/path`)
  await dialog.getByRole("button", { name: "Confirm audience change" }).click()
  await expect(dialog.getByRole("alert").filter({ hasText: "Use an HTTPS origin" })).toBeVisible()
  await origin.fill(newOrigin)
  await dialog.getByRole("button", { name: "Confirm audience change" }).click()
  await expect(dialog).toBeHidden()
  await expect(resource.getByText(newOrigin, { exact: true })).toBeVisible()
  await expect(resource.getByText(oldOrigin, { exact: true })).toHaveCount(0)
  await expect(resource.getByText(scope, { exact: true })).toBeVisible()
})
