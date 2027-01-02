import { type Browser, expect, type Page, test } from "@playwright/test"
import { fixtures, joinCommittee, leaveCommittee, signIn, sql } from "./support"

const { organiser, singer } = fixtures

// The journeys share each member's one signed-in page and the sittning the first one creates.
test.describe.configure({ mode: "serial" })

const run = Date.now().toString(36)
const choirName = `Sittning Choir ${run}`
const title = `Autumn sittning ${run}`

let organising: Page
let singing: Page
/** The sittning's management page. */
let managementPath: string
let eventPath: string

async function signedInPage(browser: Browser, user: { email: string }) {
  const page = await (await browser.newContext()).newPage()
  await signIn(page, user)
  return page
}

test.beforeAll(async ({ browser }) => {
  // The singer is in a Choir; the organiser is in Sexmästeriet, which creates the social Events.
  const choir = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [choirName])
  const choirId = choir.rows[0].id
  await sql(`insert into choir (group_id) values ($1)`, [choirId])
  await sql(`insert into choir_placement (user_id, choir_id, start_date) values ($1, $2, '2020-01-01')`, [
    singer.id,
    choirId
  ])
  await joinCommittee(organiser.id, "social-committee")
  organising = await signedInPage(browser, organiser)
  singing = await signedInPage(browser, singer)
})

test.afterAll(async () => {
  for (const page of [organising, singing]) await page.context().close()
  await leaveCommittee(organiser.id, "social-committee")
})

/** Picks the 15th of next month in a date picker, the field's label naming it. */
async function pickNextMonth(page: Page, label: string) {
  await page.getByRole("button", { name: new RegExp(`^${label}\\b`) }).click()
  const popover = page.locator('[data-slot="popover-content"]')
  await popover.getByRole("button", { name: /next month/i }).click()
  await popover.getByRole("gridcell", { name: "15" }).getByRole("button").click()
  await expect(popover).toBeHidden()
}

test("an organiser prepares a sittning's form and capacity, and publishes it", { tag: "@smoke" }, async () => {
  await organising.goto("/admin")
  const adminPages = organising.getByRole("main")
  await expect(adminPages.getByRole("link", { name: "Concerts" })).toHaveCount(0)
  await adminPages.getByRole("link", { name: "Social events" }).click()
  await expect(organising.getByRole("heading", { level: 1, name: "Social events" })).toBeVisible()
  await organising.getByRole("button", { name: "New Event" }).click()
  await expect(organising.getByRole("heading", { level: 1, name: "New Event: Social" })).toBeVisible()
  await organising.getByRole("textbox", { name: "Title", exact: true }).fill(title)
  await pickNextMonth(organising, "Starts")
  await organising.getByRole("textbox", { name: "Starts Time" }).fill("18:00")
  await expect(organising.getByText(/^Organising as: /)).toBeVisible()
  await organising.getByText("Advanced settings", { exact: true }).click()
  await organising.getByRole("textbox", { name: "Cost" }).fill("Members 250 kr, guests 300 kr")
  await organising.getByRole("button", { name: "Audience", exact: true }).click()
  await organising.getByRole("radio", { name: "Choir", exact: true }).click()
  await organising.getByRole("dialog").getByRole("checkbox", { name: choirName }).click()
  await organising.getByRole("dialog").getByRole("button", { name: "Done" }).click()

  await organising.getByRole("spinbutton", { name: "Places" }).fill("40")
  await organising.getByRole("button", { name: "Add a common question" }).click()
  await organising.getByRole("menuitem", { name: "Food fuss" }).click()
  await organising.getByRole("button", { name: "Add a common question" }).click()
  await organising.getByRole("menuitem", { name: "Drink with the meal" }).click()
  const food = organising.getByRole("group", { name: "Question 1" })
  await expect(food.getByText("Food fuss")).toBeVisible()
  await expect(food.getByRole("textbox")).toHaveCount(0)

  await organising.getByRole("button", { name: "Save Draft" }).click()
  await expect(organising).toHaveURL(/\/admin\/official-events\/social-events\/[0-9a-f-]{36}$/)
  managementPath = new URL(organising.url()).pathname
  eventPath = `/events/${managementPath.split("/").at(-1)}`
  await organising.getByRole("button", { name: "Publish", exact: true }).click()
  await organising.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click()
  await expect(organising.getByText("Event published.").first()).toBeVisible()
  // The ordinary editor's address leads here too, as does Edit on the Event's page.
  await organising.goto(`/events/manage/${managementPath.split("/").at(-1)}`)
  await expect(organising).toHaveURL(managementPath)
  await organising.goto(eventPath)
  await expect(organising.getByRole("link", { name: "Edit Event", exact: true })).toHaveAttribute(
    "href",
    managementPath
  )
  await organising.getByRole("button", { name: "Registrations", exact: true }).click()
  await expect(organising.getByRole("dialog").getByText(/0\/40 places taken/)).toBeVisible()
})

test(
  "a member registers with their answers, and the organiser sees them on the roster",
  { tag: "@smoke" },
  async () => {
    await singing.goto(eventPath)
    await expect(singing.getByRole("heading", { level: 1, name: title })).toBeVisible()
    await expect(singing.getByText("0/40 places taken")).toBeVisible()

    // The drink is required.
    await singing.getByRole("textbox", { name: "Food fuss" }).fill("No kiwi")
    await singing.getByRole("button", { name: "Vegetarian" }).click()
    await expect(singing.getByRole("textbox", { name: "Food fuss" })).toHaveValue("No kiwi, Vegetarian")
    await singing.getByRole("button", { name: "Sign up" }).click()
    await expect(singing.getByText("Answer every required question.")).toBeVisible()

    await singing.getByRole("radio", { name: "Without alcohol" }).click()
    await singing.getByRole("button", { name: "Sign up" }).click()
    await expect(singing.getByText("You have a place").first()).toBeVisible()
    await expect(singing.getByText("1/40 places taken")).toBeVisible()
    await expect(singing.getByRole("button", { name: "Withdraw" })).toBeVisible()

    await organising.goto(eventPath)
    await organising.getByRole("button", { name: "Registrations", exact: true }).click()
    await organising.getByRole("button", { name: /Singer Sixten/ }).click()
    await expect(organising.getByRole("definition").filter({ hasText: "No kiwi, Vegetarian" })).toBeVisible()
    await expect(organising.getByRole("definition").filter({ hasText: "Without alcohol" })).toBeVisible()
    await organising.getByRole("tab", { name: "Answers" }).click()
    await organising.getByRole("button", { name: /Vegetarian\s*1/ }).click()
    await expect(organising.getByRole("listitem").filter({ hasText: "Singer Sixten" })).toBeVisible()
    await expect(organising.getByRole("link", { name: "Download confirmed (CSV)" })).toBeVisible()
  }
)

test("the organiser unregisters someone, who sees that they no longer have a place", async () => {
  await organising.getByRole("tab", { name: "People" }).click()
  const entry = organising.getByRole("button", { name: /Singer Sixten/ })
  if ((await entry.getAttribute("aria-expanded")) === "false") await entry.click()
  await organising.getByRole("button", { name: "Unregister" }).click()
  const confirm = organising.getByRole("dialog", { name: "Unregister Singer Sixten?" })
  await confirm.getByRole("button", { name: "Unregister" }).click()
  await expect(organising.getByText("Singer Sixten is no longer registered.").first()).toBeVisible()
  await expect(organising.getByText("Withdrawn (1)")).toBeVisible()

  await expect(singing.getByText("You are no longer registered.")).toBeVisible()
})

test("the ordinary creator leaves out official types, and others can't open their Admin pages", async () => {
  await organising.goto("/events/manage/new?organiser=personal")
  await organising.getByRole("combobox", { name: "Event type", exact: true }).click()
  await expect(organising.getByRole("option")).toHaveText(["Rehearsal", "Booking", "Meeting", "Other"])
  await organising.keyboard.press("Escape")
  await organising.goto("/admin/official-events/concerts/new")
  await expect(organising.getByRole("heading", { level: 1, name: "No access" })).toBeVisible()
  await singing.goto(managementPath)
  await expect(singing.getByRole("heading", { level: 1, name: "No access" })).toBeVisible()
})
