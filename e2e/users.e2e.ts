import { expect, type Page } from "@playwright/test"
import { addSection, chooseLocale, fixtures, signIn, sql } from "./support"
import { test } from "./user-fixtures"

async function selectMember(page: Page, user: { username: string }) {
  await page.getByRole("dialog").getByLabel("Search members").fill(user.username)
  await page
    .getByRole("dialog")
    .getByRole("button", { name: new RegExp(user.username) })
    .click()
}

async function userMenu(page: Page, name: string, action: string) {
  await page
    .getByRole("button", { name: `Actions for ${name}` })
    .filter({ visible: true })
    .click()
  await page.getByRole("menuitem", { name: action, exact: true }).click()
  return page.getByRole("alertdialog")
}

test(
  "an Admin invites a User who activates, then erases them with their Conversation history retained",
  { tag: "@smoke" },
  async ({ page, browser }) => {
    const unique = crypto.randomUUID().slice(0, 8)
    const name = `Invited Member ${unique}`
    const email = `invited_${unique}@example.test`
    const group = `Rehearsal group ${unique}`
    const message = `Meet at the north entrance ${unique}`
    const directMessage = `Bring the folder ${unique}`

    await signIn(page, fixtures.admin)
    await page.goto("/admin/users")
    await page.getByRole("button", { name: "Add member" }).click()
    const invite = page.getByRole("dialog")
    await invite.getByLabel("Name").fill(name)
    await invite.getByLabel("Email").fill(email)
    await invite.getByRole("button", { name: "Add member" }).click()
    await expect(page.getByText("Invite sent", { exact: true }).filter({ visible: true })).toBeVisible()
    await invite.getByRole("button", { name: "Cancel" }).click()

    const verification = await sql(
      `select identifier from verification join "user" on verification.value = "user".id
     where identifier like 'reset-password:%' and "user".email = $1`,
      [email]
    )
    expect(verification.rows).toHaveLength(1)
    const token = verification.rows[0].identifier.slice("reset-password:".length)
    const redirect = `/reset-password?email=${encodeURIComponent(email)}`
    const invited = await browser.newContext()
    const witness = await browser.newContext()
    try {
      const memberPage = await invited.newPage()
      await chooseLocale(memberPage, "en")
      await memberPage.goto(`/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent(redirect)}`)
      await memberPage.getByLabel("New password", { exact: true }).fill("activated-password")
      await memberPage.getByLabel("Confirm new password").fill("activated-password")
      await memberPage.getByRole("button", { name: "Update password" }).click()
      const landing = memberPage.getByRole("heading", { level: 1, name: `Hi ${name.split(" ")[0]}` })
      await expect(landing).toBeVisible()

      await memberPage.goto("/messages")
      await memberPage.getByRole("button", { name: "Start a conversation" }).click()
      await selectMember(memberPage, fixtures.alto)
      await selectMember(memberPage, fixtures.tenor)
      const conversation = memberPage.getByRole("dialog")
      await conversation.getByLabel("Group name").fill(group)
      await conversation.getByRole("button", { name: "Create group" }).click()
      await expect(memberPage.getByRole("heading", { level: 2, name: group })).toBeVisible()
      const historyPath = new URL(memberPage.url()).pathname
      await memberPage.getByLabel("Message", { exact: true }).fill(message)
      await memberPage.getByRole("button", { name: "Send message" }).click()
      await expect(
        memberPage.locator("section[data-full-screen]").getByRole("region", { name: "Messages" }).getByText(message)
      ).toBeVisible()

      await memberPage.goto(`/members/${fixtures.alto.id}`)
      await memberPage.getByRole("button", { name: "Message", exact: true }).click()
      const direct = memberPage.getByRole("dialog")
      await direct.getByRole("button", { name: "Start conversation" }).click()
      await expect(memberPage).toHaveURL(/\/messages\/[0-9a-f-]+$/)
      const directPath = new URL(memberPage.url()).pathname
      await memberPage.getByLabel("Message", { exact: true }).fill(directMessage)
      const directSent = memberPage.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname.endsWith(`/conversations/${directPath.split("/").at(-1)}/messages`)
      )
      await memberPage.getByRole("button", { name: "Send message" }).click()
      expect((await directSent).ok()).toBe(true)
      await expect(
        memberPage.locator("section[data-full-screen]").getByText(directMessage, { exact: true })
      ).toBeVisible()

      // An Active member keeps their access until they leave CSK.
      await page
        .getByRole("button", { name: `Actions for ${name}` })
        .filter({ visible: true })
        .click()
      await expect(page.getByRole("menuitem", { name: "Deactivate", exact: true })).toHaveCount(0)
      await page.getByRole("menuitem", { name: "Change membership status", exact: true }).click()
      const statusDialog = page.getByRole("dialog", { name: `Membership status for ${name}` })
      await statusDialog.getByRole("combobox", { name: "Membership status" }).click()
      await page.getByRole("option", { name: "Former member", exact: true }).click()
      await expect(statusDialog.getByText(`${name} has no current or planned places.`)).toBeVisible()
      await statusDialog.getByRole("button", { name: "Mark as former" }).click()
      await expect(page.getByText("Membership status updated", { exact: true }).filter({ visible: true })).toBeVisible()

      const deactivation = await userMenu(page, name, "Deactivate")
      await deactivation.getByRole("button", { name: "Deactivate" }).click()
      await expect(page.getByText("Member deactivated", { exact: true }).filter({ visible: true })).toBeVisible()

      await page.getByRole("combobox", { name: "Access" }).selectOption({ label: "Deactivated members" })
      await expect(
        page.getByRole("row").filter({ hasText: name }).getByText("Deactivated", { exact: true })
      ).toBeVisible()
      const erasure = await userMenu(page, name, "Delete")
      await erasure.getByLabel(`Type delete ${name} to confirm`).fill(`delete ${name}`)
      await erasure.getByRole("button", { name: "Delete", exact: true }).click()
      await expect(page.getByText("Member deleted", { exact: true }).filter({ visible: true })).toBeVisible()
      await expect(page.getByRole("button", { name: `Actions for ${name}` })).toHaveCount(0)

      const witnessPage = await witness.newPage()
      await signIn(witnessPage, fixtures.alto)
      await witnessPage.goto(historyPath)
      const history = witnessPage.locator("section[data-full-screen]").getByRole("region", { name: "Messages" })
      await expect(history.getByText(message)).toBeVisible()
      await expect(history.getByText("Erased member", { exact: true })).toBeVisible()

      await witnessPage.goto(directPath)
      const directHistory = witnessPage.locator("section[data-full-screen]")
      await expect(directHistory.getByRole("heading", { name: "Erased member" })).toBeVisible()
      await expect(directHistory.getByRole("region", { name: "Messages" }).getByText(directMessage)).toBeVisible()
      await expect(directHistory.getByText("This conversation is read-only.")).toBeVisible()
      await expect(directHistory.getByRole("button", { name: "Send message" })).toHaveCount(0)
    } finally {
      await invited.close()
      await witness.close()
    }
  }
)

test("an Admin reviews a CSV with an existing email and invites the remaining User", async ({ page }) => {
  const unique = crypto.randomUUID().slice(0, 8)
  const name = `Imported Member ${unique}`
  await signIn(page, fixtures.admin)
  await page.goto("/admin/users")
  await page.getByRole("button", { name: "Import users" }).click()
  const dialog = page.getByRole("dialog")
  const file = dialog.getByLabel("CSV file")
  await file.setInputFiles({ name: "large.csv", mimeType: "text/csv", buffer: Buffer.alloc(1_000_001) })
  await expect(dialog.getByText("The CSV must be 1 MB or smaller.")).toBeVisible()
  await file.setInputFiles({
    name: "members.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `name,email,membership,joinedAt\nDuplicate,${fixtures.tenor.email.toUpperCase()},,\n${name},imported_${unique}@example.test,passive,2020\n`
    )
  })
  await expect(dialog.getByText("A member with that email already exists.")).toBeVisible()
  await expect(dialog.getByText("Write the term like VT20 or HT20.")).toBeVisible()
  await dialog.getByRole("textbox", { name: "Joined" }).last().fill("VT20")
  await expect(dialog.getByText("1 invite(s) ready to send")).toBeVisible()
  const refresh = Promise.withResolvers<void>()
  await page.route(
    (url) => url.pathname === "/api/v1/users",
    async (route) => {
      if (route.request().method() === "GET") await refresh.promise
      await route.continue()
    }
  )
  const refreshing = page.waitForRequest(
    (request) => request.method() === "GET" && new URL(request.url()).pathname === "/api/v1/users"
  )
  try {
    await dialog.getByRole("button", { name: "Confirm and send invites" }).click()
    await expect(dialog.getByText("1 sent, 0 created but not sent, 0 failed.")).toBeVisible()
    await refreshing
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden({ timeout: 3_000 })
  } finally {
    refresh.resolve()
  }
  await expect(page.getByRole("button", { name: `Actions for ${name}` }).filter({ visible: true })).toBeVisible()
})

test("on a phone, an Admin opens a person in the import to correct them", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const name = `Pocket Member ${crypto.randomUUID().slice(0, 8)}`
  await signIn(page, fixtures.admin)
  await page.goto("/admin/users")
  await page.getByRole("button", { name: "Import users" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("CSV file").setInputFiles({
    name: "members.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`name,email,joinedAt,section\n${name},pocket@example.test,2020,XXB1\n`)
  })
  const person = dialog.getByRole("button", { name })
  await expect(person).toContainText("XXB1")
  await expect(dialog.getByRole("textbox", { name: "Joined" })).toHaveCount(0)

  await person.click()
  await expect(dialog.getByText("Write the term like VT20 or HT20.")).toBeVisible()
  await dialog.getByRole("textbox", { name: "Joined" }).fill("VT20")
  await expect(dialog.getByText("Write an active choir and the voice sung there, like KKB1.")).toBeVisible()
  await dialog.getByRole("textbox", { name: "Section" }).fill("")
  await expect(dialog.getByText("1 invite(s) ready to send")).toBeVisible()
})

test("an Admin resets a member's two-factor sign-in, who then signs in with their password", async ({
  page,
  users
}) => {
  const locked = await users.withTotp(`Locked Lova ${crypto.randomUUID().slice(0, 8)}`)
  await signIn(page, fixtures.admin)
  await page.goto("/admin/users")
  await page.getByLabel("Search").fill(locked.email)
  const dialog = await userMenu(page, locked.name, "Reset 2FA")
  await expect(dialog.getByRole("heading")).toHaveText(`Reset 2FA for ${locked.name}?`)
  await dialog.getByRole("button", { name: "Reset 2FA" }).click()
  await expect(page.getByText(`${locked.name} can now sign in with only their password.`)).toBeVisible()

  await page.context().clearCookies()
  await signIn(page, locked)
  await expect(page.getByRole("heading", { level: 1, name: "Hi Locked" })).toBeVisible()
})

test("a non-Admin is denied on each Admin page", async ({ page }) => {
  await signIn(page, fixtures.tenor)
  for (const path of ["/admin/users", "/admin/notifications", "/admin/oidc-clients"]) {
    await page.goto(path)
    await expect(page.getByRole("heading", { name: "No access" })).toBeVisible()
  }
})

test("an Admin views account details and corrects a fresh member", async ({ page }) => {
  const unique = crypto.randomUUID().slice(0, 8)
  const name = `Member ${unique}`
  const email = `${unique}@example.test`
  const choirName = `Choir ${unique}`
  const choir = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [choirName])
  await sql(`insert into choir (group_id) values ($1)`, [choir.rows[0].id])
  await addSection(choir.rows[0].id, "B")
  await signIn(page, fixtures.admin)
  await page.goto("/admin/users")
  await page.getByRole("button", { name: "Add member" }).click()
  const invite = page.getByRole("dialog")
  await invite.getByLabel("Name").fill(name)
  await invite.getByLabel("Email").fill(email)
  await invite.getByLabel("Joined CSK").fill("2020")
  await invite.getByRole("button", { name: "Add member" }).click()
  await expect(invite.getByText("Write the term like VT20 or HT20.")).toBeVisible()
  await invite.getByLabel("Joined CSK").fill("HT20")
  await invite.getByLabel("Section").click()
  await page.getByRole("option", { name: `${choirName}B1` }).click()
  await invite.getByRole("button", { name: "Add member" }).click()
  await expect(page.getByText("Invite sent", { exact: true }).filter({ visible: true })).toBeVisible()
  await invite.getByRole("button", { name: "Cancel" }).click()
  await page.getByRole("button", { name: `Actions for ${name}` }).click()
  await page.getByRole("menuitem", { name: "Edit member details", exact: true }).click()
  const details = page.getByRole("dialog")
  await expect(details.getByText("User ID", { exact: true })).toBeVisible()
  await expect(details.getByText("Password set", { exact: true })).toHaveCount(0)
  await expect(details.getByText("Two-factor enabled", { exact: true })).toHaveCount(0)
  await expect(details.getByLabel("Joined CSK")).toHaveValue("2020-09-15")
  await details.getByLabel("Joined CSK").fill("2019-09-01")
  await expect(details.getByText("A changed email address must be verified again.", { exact: true })).toBeVisible()
  await details.getByLabel("Name").fill(`Corrected ${name}`)
  await details.getByLabel("Email").fill(`corrected-${email}`)
  await details.getByRole("button", { name: "Save", exact: true }).click()
  await expect(page.getByRole("row").filter({ hasText: `Corrected ${name}` })).toContainText(`corrected-${email}`)
  await page.reload()
  await expect(page.getByRole("row").filter({ hasText: `Corrected ${name}` })).toContainText(`corrected-${email}`)
  await page.getByRole("button", { name: `Actions for Corrected ${name}` }).click()
  await page.getByRole("menuitem", { name: "Edit member details", exact: true }).click()
  const reopened = page.getByRole("dialog")
  await expect(reopened.getByLabel("Joined CSK")).toHaveValue("2019-09-01")
  const memberId = await reopened.locator("dd").innerText()
  await page.goto(`/members/${memberId}/history`)
  await expect(page.getByText("Joined CSK", { exact: true })).toBeVisible()
  await expect(page.getByText(choirName).first()).toBeVisible()
  await page.getByRole("button", { name: "Edit history" }).click()
  await expect(page.getByText("Joined CSK", { exact: true })).toBeVisible()
})
