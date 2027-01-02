import { expect } from "@playwright/test"
import { mark, marker, primaryNavigation, signIn } from "./support"
import { test } from "./user-fixtures"

test("leaving a Post with unsaved changes asks first, and the changes wait for the way back", async ({
  page,
  users
}) => {
  await signIn(page, await users.create("Unsaved Author", { role: "admin" }))
  await page.goto("/news/new?publisher=personal")
  const title = page.getByLabel("Title", { exact: true })
  await title.fill("Half-written news")
  await mark(page)

  const members = primaryNavigation(page).getByRole("link", { name: "Members", exact: true })
  const leaving = page.getByRole("alertdialog", { name: "Leave without saving?" })

  await members.click()
  await leaving.getByRole("button", { name: "Stay" }).click()
  await expect(leaving).toBeHidden()
  await expect(page).toHaveURL(/\/news\/new\?publisher=personal$/)
  await expect(title).toHaveValue("Half-written news")
  await expect(primaryNavigation(page).getByRole("link", { name: "News", exact: true })).toHaveClass(
    /text-\(--nav-current\)/
  )
  await expect(members).not.toHaveClass(/text-\(--nav-current\)/)

  await members.click()
  await leaving.getByRole("button", { name: "Leave" }).click()
  await expect(page).toHaveURL(/\/members$/)

  await page.goBack()
  await expect(title).toHaveValue("Half-written news")
  expect(await marker(page)).toBe("same document")
})
