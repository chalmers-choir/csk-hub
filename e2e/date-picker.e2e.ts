import { expect } from "@playwright/test"
import { signIn } from "./support"
import { test } from "./user-fixtures"

test("date fields warm one calendar before opening and navigate directly between years", async ({ page, users }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const member = await users.create("Calendar Clara")
  const releaseCalendar = Promise.withResolvers<void>()
  let calendarRequests = 0
  await page.route(/\/assets\/calendar-[A-Za-z0-9_-]{8}\.js$/, async (route) => {
    calendarRequests++
    await releaseCalendar.promise
    await route.continue()
  })
  try {
    await signIn(page, member)
    await page.goto("/events")
    expect(calendarRequests).toBe(0)
    await page.getByRole("button", { name: "New Event" }).click()
    await expect(page.getByText("Organising as: Myself", { exact: true })).toBeVisible()
    await page.getByRole("switch", { name: "All day" }).click()
    const firstDay = page.getByRole("button", { name: /^First day\b/ })
    const lastDay = page.getByRole("button", { name: /^Last day\b/ })
    await expect(firstDay).toBeVisible()
    // The fields start the shared lazy import themselves, before either calendar is opened.
    await expect.poll(() => calendarRequests).toBe(1)
    await firstDay.click()
    await expect(page.locator('[data-slot="calendar-loading"] [data-slot="skeleton"]').first()).toBeVisible()
    releaseCalendar.resolve()
    const calendar = page.locator('[data-slot="calendar"]')
    const year = calendar.getByRole("combobox", { name: "Choose the Year" })
    await expect(year).toBeVisible()
    await year.press("Enter")
    await expect(page.getByRole("listbox")).toBeVisible()
    await page.keyboard.type("2017")
    await page.keyboard.press("Enter")
    await expect(year).toContainText("2017")
    await calendar.getByRole("gridcell", { name: "15", exact: true }).getByRole("button").click()
    await expect(firstDay).toContainText("2017")
    await expect(calendar).toBeHidden()

    // The warmed second opening has no placeholder; the year jump alone never commits a new date.
    await firstDay.click()
    await expect(year).toContainText("2017")
    await year.click()
    await page.getByRole("option", { name: "2027", exact: true }).click()
    await expect(year).toContainText("2027")
    await expect(firstDay).toContainText("2017")
    await calendar.getByRole("gridcell", { name: "15", exact: true }).getByRole("button").click()
    await expect(firstDay).toContainText("2027")
    await lastDay.click()
    await expect(year).toContainText("2027")
    await expect(calendar.getByRole("gridcell", { name: "14", exact: true }).getByRole("button")).toBeDisabled()
    await year.click()
    await expect(page.getByRole("listbox")).toBeVisible()
    await expect(page.getByRole("option", { name: "2017", exact: true })).toHaveCount(0)
    expect(calendarRequests).toBe(1)
  } finally {
    releaseCalendar.resolve()
  }
})
