import { type Browser, expect, type Page, type Request, type Response, test } from "@playwright/test"
import { addSection, fixtures, holdBack, primaryNavigation, signIn, skeletons, sql } from "./support"

const { organiser, singer, admin, conductor } = fixtures
const realtime = Boolean(process.env.REDIS_URL || process.env.E2E_STACK)

// Sign-in is rate limited in the stack, so the journeys share each member's one signed-in page.
test.describe.configure({ mode: "serial" })

// Groups and reasons of this run's own, so a stack that ran the journeys before holds none of the same name.
const run = Date.now().toString(36)
const choirName = `Events Choir ${run}`
const gigName = `Events Gig ${run}`
const reasonLabel = `Exam week ${run}`
const title = `Spring gig ${run}`

let organising: Page
let singing: Page
let administering: Page
let conducting: Page
/** The management page of the Event the first journey publishes. */
let managementPath: string
let rehearsalPath: string

async function signedInPage(browser: Browser, user: { email: string }) {
  const page = await (await browser.newContext()).newPage()
  await signIn(page, user)
  return page
}

test.beforeAll(async ({ browser }) => {
  // The singer and Dirigent belong to a Choir, and the organiser leads a gig group.
  const choir = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [choirName])
  const choirId = choir.rows[0].id
  await sql(`insert into choir (group_id) values ($1)`, [choirId])
  const sectionId = await addSection(choirId, "B")
  const gig = await sql(`insert into "group" (name, type) values ($1, 'gig-group') returning id`, [gigName])
  const gigId = gig.rows[0].id
  await sql(
    `insert into direct_membership (user_id, group_id, start_date, voice)
     values ($1, $2, '2020-01-01', 'B2')`,
    [organiser.id, gigId]
  )
  await sql(
    `with placement as (
       insert into choir_placement (user_id, choir_id, start_date) values ($1, $2, '2020-01-01') returning id
     )
     insert into voice_period (placement_id, start_date, section_id, voice)
     select id, '2020-01-01', $3, 'B1' from placement`,
    [singer.id, choirId, sectionId]
  )
  await sql(`insert into choir_placement (user_id, choir_id, start_date) values ($1, $2, '2020-01-01')`, [
    conductor.id,
    choirId
  ])
  await sql(`insert into voice_capability (user_id, voice) values ($1, 'B1')`, [singer.id])
  await sql(
    `insert into position_appointment (user_id, position_code, context_group_id, start_date)
     values ($1, 'gigledare', $3, '2020-01-01'), ($2, 'dirigent', $4, '2020-01-01')`,
    [organiser.id, conductor.id, gigId, choirId]
  )
  await sql(`insert into absence_reason (label) values ($1)`, [reasonLabel])
  organising = await signedInPage(browser, organiser)
  singing = await signedInPage(browser, singer)
  administering = await signedInPage(browser, admin)
  conducting = await signedInPage(browser, conductor)
})

test.afterAll(async () => {
  for (const page of [organising, singing, administering, conducting]) await page.context().close()
})

/** Picks the 15th of next month in a date picker, the field's label naming it. */
async function pickNextMonth(page: Page, label: string) {
  await page.getByRole("button", { name: new RegExp(`^${label}\\b`) }).click()
  const popover = page.locator('[data-slot="popover-content"]')
  await popover.getByRole("button", { name: /next month/i }).click()
  await popover.getByRole("gridcell", { name: "15" }).getByRole("button").click()
  await expect(popover).toBeHidden()
}

/** Chooses an option of a select field by its label, the first such field unless told which. */
async function choose(page: Page, label: string, option: string, which = 0) {
  await page.getByRole("combobox", { name: label, exact: true }).nth(which).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

test("an organiser creates and publishes an Event, and only its audience sees it", { tag: "@smoke" }, async () => {
  await organising.goto("/events")
  await organising.getByRole("button", { name: "New Event" }).click()
  const organisers = organising.getByRole("dialog", { name: "Organising as:" })
  await expect(organisers.getByRole("button", { name: "Myself" })).toBeVisible()
  await organisers.getByRole("button", { name: gigName }).click()
  await expect(organising.getByRole("heading", { level: 1, name: "New Event" })).toBeVisible()
  await expect(organising).toHaveURL(/\/events\/manage\/new\?organiser=[0-9a-f-]+$/)
  await expect(organising.getByRole("dialog", { name: "Organising as:" })).toHaveCount(0)

  await choose(organising, "Event type", "Other")
  await choose(organising, "Participation mode", "Response required")
  await organising.getByRole("textbox", { name: "Title", exact: true }).fill(title)
  await pickNextMonth(organising, "Starts")
  await organising.getByRole("textbox", { name: "Starts Time" }).fill("18:00")
  await expect(organising.getByText(`Organising as: ${gigName}`, { exact: true })).toBeVisible()
  await organising.getByRole("button", { name: "Audience", exact: true }).click()
  await organising.getByRole("radio", { name: "Can sing", exact: true }).click()
  await organising.getByRole("checkbox", { name: "B1", exact: true }).click()
  await expect(organising.getByRole("checkbox", { name: "Active", exact: true })).toBeChecked()
  await expect(organising.getByRole("checkbox", { name: "Passive" })).not.toBeChecked()
  await organising.getByRole("dialog").getByRole("button", { name: "Done" }).click()
  await expect(organising.getByRole("button", { name: "Audience", exact: true })).toContainText("Can sing B1")
  await expect(organising.getByRole("button", { name: "Add detail" })).toBeHidden()
  await organising.getByText("Advanced settings", { exact: true }).click()
  await organising.getByRole("button", { name: "Add detail" }).click()
  await organising.getByRole("textbox", { name: "Detail 1 label" }).fill("Dress code")
  await organising.getByRole("textbox", { name: "Value", exact: true }).fill("Kavaj")
  await organising.getByRole("button", { name: "Save Draft" }).click()
  await expect(organising).toHaveURL(/\/events\/manage\/[0-9a-f-]{36}$/)
  managementPath = new URL(organising.url()).pathname
  await expect(organising.getByRole("heading", { level: 1, name: new RegExp(title) })).toContainText("Draft")

  await expect(organising.getByRole("button", { name: "Audience", exact: true })).toContainText("Can sing B1")

  // A Draft is for its managers only.
  await singing.goto(managementPath.replace("/manage", ""))
  await expect(singing.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible()

  await singing.goto("/")
  const home = singing.getByRole("main")
  await expect(home.getByRole("heading", { name: "Next up" })).toBeVisible()
  await expect(home.getByText("Nothing coming up for you right now.")).toBeVisible()
  await expect(home.getByRole("heading", { name: "Coming up" })).toBeVisible()
  await expect(home.getByText("No more upcoming events.")).toBeVisible()
  await expect(home.getByText("No unread posts.")).toBeVisible()
  await singing.evaluate(() => {
    document.documentElement.dataset.homeJourney = "same document"
  })

  await organising.getByRole("button", { name: "Publish", exact: true }).click()
  await organising.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click()
  await expect(organising.getByText("Event published.").first()).toBeVisible()
  await expect(organising.getByRole("heading", { level: 1, name: new RegExp(title) })).toContainText("Published")
  await organising.getByRole("textbox", { name: "Place or detail" }).fill("Main entrance")
  await organising.getByRole("button", { name: "Save changes" }).click()
  await expect(organising).toHaveURL(managementPath.replace("/manage", ""))
  await expect(organising.getByRole("heading", { level: 1, name: title })).toBeVisible()
  await expect(organising.getByText("Main entrance", { exact: true })).toBeVisible()
  await organising.goto("/events/manage")
  await expect(
    organising
      .getByRole("link", { name: new RegExp(title) })
      .getByTitle("For Can sing B1")
      .getByText("For B1", { exact: true })
  ).toBeVisible()

  if (!realtime) await singing.reload()
  const nextEvent = home.getByRole("link", { name: new RegExp(`Next up.*${title}`) })
  await expect(nextEvent).toBeVisible({ timeout: 20_000 })
  await expect(home.getByText("No more upcoming events.")).toBeVisible()
  await expect(nextEvent).toHaveAttribute("href", managementPath.replace("/manage", ""))
  if (realtime) await expect(singing.locator("html")).toHaveAttribute("data-home-journey", "same document")
  await nextEvent.click()
  await expect(singing.getByRole("heading", { level: 1, name: title })).toBeVisible()
  await expect(singing.getByText("Can sing B1", { exact: true })).toBeVisible()
  await expect(singing.getByRole("heading", { name: "Good to know" })).toBeVisible()
  await expect(singing.getByText("Kavaj", { exact: true })).toBeVisible()

  // The admin can inspect the gig, but it is not the admin's next personal Event.
  await administering.goto("/")
  await expect(administering.getByText("Nothing coming up for you right now.")).toBeVisible()
  await expect(administering.getByRole("link", { name: new RegExp(title) })).toHaveCount(0)
  await administering.getByRole("main").getByRole("link", { name: "Admin", exact: true }).click()
  await administering.locator('a[href="/admin/all-events"]').click()
  await expect(administering.getByRole("heading", { level: 1, name: "All Events" })).toBeVisible()
  await expect(administering.getByRole("link", { name: new RegExp(title) })).toBeVisible()
  await expect(administering.getByRole("link", { name: new RegExp(title) })).toContainText("Other audience")
  await singing.goto("/admin/all-events")
  await expect(singing.getByRole("heading", { level: 1, name: "No access" })).toBeVisible()

  // My Events stays scoped to the caller's own manageable Events, even at an old bookmarked URL.
  await administering.goto("/events/manage")
  await expect(administering.getByRole("heading", { level: 1, name: "My Events" })).toBeVisible()
  await expect(administering.getByRole("switch", { name: "All events" })).toHaveCount(0)
  await expect(administering.getByRole("link", { name: new RegExp(title) })).toHaveCount(0)
  await administering.goto("/events/manage?scope=all")
  await expect(administering.getByRole("heading", { level: 1, name: "My Events" })).toBeVisible()
  await expect(administering.getByRole("switch", { name: "All events" })).toHaveCount(0)
  await expect(administering.getByRole("link", { name: new RegExp(title) })).toHaveCount(0)
})

test(
  "an Event opens from the calendar with its title, time and place, and its RSVP follows",
  { tag: "@smoke" },
  async () => {
    const pagePath = managementPath.replace("/manage", "")
    const main = singing.getByRole("main")
    const yes = main.getByRole("button", { name: "Yes", exact: true })

    await singing.goto("/events")
    const answer = await holdBack(singing, `/api/v1${pagePath}`)
    await singing.locator(`a[href="${pagePath}"]`).click()
    await expect(singing.getByRole("heading", { level: 1, name: title })).toBeVisible()
    await expect(main.getByText("Main entrance", { exact: true })).toBeVisible()
    await expect(skeletons(singing).first()).toBeVisible()
    await expect(yes).toHaveCount(0)
    answer()
    await expect(yes).toBeVisible()
    await expect(skeletons(singing)).toHaveCount(0)
  }
)

test("a member answers No with an Absence reason, which only they and the organisers see", async () => {
  await singing.goto("/events")
  const upcoming = singing.getByRole("link", { name: new RegExp(title) })
  await expect(upcoming.getByTitle(/^Not answered/)).toBeVisible()
  await upcoming.click()
  await expect(singing.getByText("Are you coming?")).toBeVisible()
  await singing.getByRole("button", { name: "No", exact: true }).click()
  const dialog = singing.getByRole("dialog", { name: "Why can't you come?" })
  await choose(singing, "Reason (optional)", reasonLabel)
  await dialog.getByRole("textbox", { name: "Message to the organiser (optional)" }).fill("Back on Friday")
  await dialog.getByRole("button", { name: "Save" }).click()
  await expect(dialog).toBeHidden()
  await expect(singing.getByText("You can't come")).toBeVisible()
  // Non-attending members are not listed in the public attendance list.
  await expect(singing.getByText("Nobody yet", { exact: true })).toBeVisible()

  await singing.goto("/events")
  await expect(singing.getByTitle("Your answer: No")).toBeVisible()

  // The Admin's page for the Event lists the reason with the Response.
  await administering.goto(managementPath.replace("/manage", ""))
  await administering.getByRole("button", { name: "View responses", exact: true }).click()
  const responses = administering.getByRole("dialog", { name: "Responses" })
  await expect(responses.getByRole("row").filter({ hasText: "Singer Sixten" })).toContainText(reasonLabel)
  await expect(responses.getByRole("row").filter({ hasText: "Singer Sixten" })).toContainText("Back on Friday")
  await expect(responses.getByRole("row").filter({ hasText: "Singer Sixten" }).locator("time")).toBeVisible()
})

test("an organiser shows an Event to everyone, who see it is for others, and takes that back", async () => {
  const upcoming = administering.getByRole("main").getByRole("link", { name: new RegExp(title) })
  await sql(
    `insert into association_membership (user_id,status,start_date) values ($1,'active','2020-01-01') on conflict do nothing`,
    [admin.id]
  )
  async function showTo(enabled: boolean) {
    await organising.goto(managementPath)
    await organising.getByRole("button", { name: "Preferences" }).click()
    const dialog = organising.getByRole("dialog", { name: "Visibility" })
    const csk = dialog.getByRole("switch", { name: "CSK" })
    await expect(csk).toBeChecked({ checked: !enabled })
    await csk.click()
    for (const name of ["MK", "DK", "KK"]) {
      const choir = dialog.getByRole("switch", { name })
      await expect(choir).toBeChecked({ checked: enabled })
      if (enabled) await expect(choir).toBeDisabled()
      else await expect(choir).toBeEnabled()
    }
    await dialog.getByRole("button", { name: "Done" }).click()
    await expect(dialog).toBeHidden()
    await organising.getByRole("button", { name: "Save changes" }).click()
    await expect(organising).toHaveURL(managementPath.replace("/manage", ""))
    // The Admin's own calendar holds only what they would see without the role.
    await administering.goto("/events")
    await expect(administering.getByRole("heading", { level: 1 })).toBeVisible()
  }

  await showTo(true)
  await expect(upcoming).toContainText("Other audience")
  await expect(upcoming.getByTitle(/^Not answered/)).toHaveCount(0)
  await upcoming.click()
  await expect(administering.getByText("Can sing B1", { exact: true })).toBeVisible()
  await expect(administering.getByText("Membership · Active", { exact: true })).toBeVisible()
  await expect(administering.getByText("Everyone in CSK can see it", { exact: true })).toHaveCount(0)
  await expect(administering.getByText("Are you coming?")).toBeVisible()

  await showTo(false)
  await expect(upcoming).toHaveCount(0)
})

test("a Dirigent edits an individual Rehearsal in a Series generated by an Admin", async () => {
  const releaseOptions = await holdBack(administering, "/api/v1/events/form-options")
  await administering.goto("/events?type=Concert")
  const create = administering.getByRole("button", { name: "New Event" })
  await create.click()
  await expect(administering).toHaveURL(/\/events\?type=Concert$/)
  await expect(administering.getByRole("heading", { level: 1, name: "Events" })).toBeVisible()
  releaseOptions()
  const organiserDialog = administering.getByRole("dialog", { name: "Organising as:" })
  await expect(organiserDialog).toBeVisible()
  await expect(administering).toHaveURL(/\/events\?type=Concert$/)
  await administering.keyboard.press("Escape")
  await expect(organiserDialog).toBeHidden()
  await expect(administering).toHaveURL(/\/events\?type=Concert$/)
  await expect(create).toBeFocused()
  await create.click()
  await organiserDialog.getByRole("button", { name: "Myself" }).click()
  await expect(administering).toHaveURL(/\/events\/manage\/new\?organiser=personal$/)
  await administering.goBack()
  await expect(administering).toHaveURL(/\/events\?type=Concert$/)
  await expect(organiserDialog).toHaveCount(0)
  // My Events uses the same pre-navigation choice.
  await administering.goto("/events/manage")
  await expect(administering.getByRole("heading", { level: 1, name: "My Events" })).toBeVisible()
  await administering.getByRole("button", { name: "New Event" }).click()
  await expect(organiserDialog).toBeVisible()
  await expect(administering).toHaveURL(/\/events\/manage$/)
  await organiserDialog.getByRole("button", { name: "Myself" }).click()
  await expect(administering.getByText("Organising as: Myself", { exact: true })).toBeVisible()
  await administering.reload()
  await expect(administering.getByText("Organising as: Myself", { exact: true })).toBeVisible()
  await administering.goto("/admin")
  const eventAdmin = administering.getByRole("region", { name: "Events", exact: true })
  await expect(eventAdmin.getByRole("link", { name: "Event settings" })).toBeVisible()
  await expect(eventAdmin.getByRole("link", { name: "All Events" })).toBeVisible()
  const postAdmin = administering.getByRole("region", { name: "Posts", exact: true })
  await expect(postAdmin.getByRole("link", { name: "All Posts" })).toBeVisible()
  await expect(postAdmin.getByRole("link")).toHaveCount(1)
  await eventAdmin.getByRole("link", { name: /Rehearsal schedule/ }).click()
  await expect(administering.getByRole("heading", { level: 1, name: "Rehearsal schedule" })).toBeVisible()

  await administering.getByRole("button", { name: "New rehearsal series" }).click()
  await choose(administering, "Choir", choirName)
  await choose(administering, "Weekday", "Tuesday")
  // Filtering the list below leaves the half-filled series as it was.
  const schedulePeriod = administering.getByRole("navigation", { name: "Which rehearsals" })
  await schedulePeriod.getByRole("link", { name: "Past" }).click()
  await expect(administering).toHaveURL(/when=past/)
  await expect(administering.getByRole("combobox", { name: "Weekday", exact: true })).toContainText("Tuesday")
  await schedulePeriod.getByRole("link", { name: "Upcoming" }).click()
  await expect(administering).not.toHaveURL(/when=past/)
  await pickNextMonth(administering, "First day")
  await administering.getByRole("button", { name: /^Last day\b/ }).click()
  const popover = administering.locator('[data-slot="popover-content"]')
  await popover.getByRole("button", { name: /next month/i }).click()
  await popover.getByRole("gridcell", { name: "15" }).getByRole("button").click()
  await administering.getByRole("button", { name: "Preview dates" }).click()
  await expect(administering.getByText("Dates", { exact: true })).toBeVisible()
  await administering.getByRole("button", { name: /^Create \d+ rehearsals?$/ }).click()
  await expect(administering.getByText("The rehearsals were created as Drafts.").first()).toBeVisible()

  const list = administering.getByRole("region", { name: "Planned rehearsals" })
  await expect(list.getByText(new RegExp(`${choirName} · ${choirName} rehearsals`)).first()).toBeVisible()

  await conducting.goto("/events")
  await expect(conducting.getByRole("link", { name: "Rehearsal schedule" })).toHaveCount(0)
  await primaryNavigation(conducting).getByRole("link", { name: "Admin" }).click()
  const conductorAdmin = conducting.getByRole("main")
  await expect(conductorAdmin.getByRole("link", { name: /Rehearsal schedule/ })).toBeVisible()
  await expect(conductorAdmin.getByRole("link", { name: /Gig groups|Board|Event settings/ })).toHaveCount(0)
  await conductorAdmin.getByRole("link", { name: /Rehearsal schedule/ }).click()
  const conductorList = conducting.getByRole("region", { name: "Planned rehearsals" })
  await expect(conductorList.getByText(new RegExp(`${choirName} · ${choirName} rehearsals`)).first()).toBeVisible()
  await expect(conducting.getByRole("button", { name: "New rehearsal series" })).toHaveCount(0)
  await conducting.getByRole("link", { name: "Single rehearsal" }).click()
  await expect(conducting.getByRole("textbox", { name: "Title", exact: true })).toBeVisible()
  await expect(conducting.getByText(`Organising as: ${choirName}`, { exact: true })).toBeVisible()
  await conducting.goBack()
  await expect(conductorList).toBeVisible()
  await expect(conductorList.getByRole("button", { name: /^Publish \d+ Drafts?$/ })).toHaveCount(0)
  await conductorList.getByRole("link", { name: "Edit", exact: true }).first().click()
  await expect(conducting).toHaveURL(/\/admin\/official-events\/rehearsals\/[0-9a-f-]{36}$/)
  const rehearsalTitle = `Rehearsal with guest ${run}`
  await conducting.getByRole("textbox", { name: "Title", exact: true }).fill(rehearsalTitle)
  await conducting.getByRole("button", { name: "Save changes" }).click()
  await expect(conducting.getByRole("heading", { level: 1, name: new RegExp(rehearsalTitle) })).toBeVisible()
  rehearsalPath = `/events/${new URL(conducting.url()).pathname.split("/").at(-1)}`

  await singing.goto("/")
  const home = singing.getByRole("main")
  await expect(home.getByText("No more upcoming events.")).toBeVisible()
  await list.getByRole("button", { name: /^Publish \d+ Drafts?$/ }).click()
  await administering
    .getByRole("dialog")
    .getByRole("button", { name: /^Publish \d+ Drafts?$/ })
    .click()
  await expect(administering.getByText("The Drafts were published.").first()).toBeVisible()

  if (!realtime) await singing.reload()
  await expect(home.getByText("Choir rehearsal", { exact: true }).first()).toBeVisible({ timeout: 20_000 })
  await expect(home.getByText("No more upcoming events.")).toHaveCount(0)
  await singing.goto("/events")
  await expect(singing.getByText("Choir rehearsal").first()).toBeVisible()
  await singing.getByRole("button", { name: "Type", exact: true }).click()
  await singing.getByRole("menuitemradio", { name: "Rehearsal", exact: true }).click()
  await expect(singing.getByRole("menu")).toBeHidden()
  await expect(singing).toHaveURL(/type=Rehearsal/)
  await expect(singing.getByRole("link", { name: new RegExp(title) })).toHaveCount(0)
  await singing.getByRole("button", { name: "Type: Rehearsal", exact: true }).click()
  await singing.getByRole("menuitemradio", { name: "All types", exact: true }).click()
  await expect(singing.getByRole("link", { name: new RegExp(title) })).toBeVisible()
})

test("members see rehearsal attendees grouped by voice, the conductor sees a response table", async () => {
  await singing.goto(rehearsalPath)
  await singing.getByRole("button", { name: "Yes", exact: true }).click()
  await expect(singing.getByText("You're coming")).toBeVisible()
  await expect(singing.getByRole("button", { name: "View responses", exact: true })).toHaveCount(0)
  const voiceGroup = singing.locator("section").filter({ has: singing.getByRole("heading", { name: "B1 (1)" }) })
  await expect(voiceGroup.getByRole("listitem").filter({ hasText: "Singer Sixten" })).toBeVisible()
  await conducting.goto(rehearsalPath)
  await conducting.getByRole("button", { name: "View responses", exact: true }).click()
  const responses = conducting.getByRole("dialog", { name: "Responses" })
  await expect(responses.getByRole("table").getByRole("row").filter({ hasText: "Singer Sixten" })).toContainText("Yes")
  await expect(responses.getByRole("heading", { name: "B1 (1)" })).toHaveCount(0)
})

test("a member manages only the Events they organise themselves", async () => {
  await singing.goto("/events")
  await expect(singing.getByRole("button", { name: "New Event" })).toBeVisible()
  await expect(singing.getByRole("link", { name: "My Events" })).toHaveCount(0)

  await singing.goto(managementPath)
  await expect(singing.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible()
  await singing.goto("/events/manage")
  await expect(singing.getByRole("button", { name: "Upcoming", exact: true })).toHaveAttribute("aria-pressed", "true")
  await singing.getByRole("button", { name: "Previous", exact: true }).click()
  await expect(singing.getByRole("button", { name: "Previous", exact: true })).toHaveAttribute("aria-pressed", "true")
  await singing.getByRole("button", { name: "Upcoming", exact: true }).click()
  await expect(singing.getByText("No upcoming Events match.")).toBeVisible()
  await expect(singing.getByRole("switch", { name: "All events" })).toHaveCount(0)
  await singing.getByRole("button", { name: "New Event" }).click()
  await expect(singing.getByText("Organising as: Myself", { exact: true })).toBeVisible()
  const ownTitle = `Board games ${run}`
  await singing.getByRole("textbox", { name: "Title", exact: true }).fill(ownTitle)
  await pickNextMonth(singing, "Starts")
  await singing.getByRole("textbox", { name: "Starts Time" }).fill("18:00")
  await singing.getByRole("button", { name: "Save Draft" }).click()
  await expect(singing.getByRole("heading", { level: 1, name: new RegExp(ownTitle) })).toContainText("Draft")
  await singing.goto("/events/manage")
  await expect(singing.getByRole("link", { name: new RegExp(ownTitle) })).toContainText("Organised by Singer Sixten")
  await singing.goto("/events")
  await expect(singing.getByRole("link", { name: "My Events" })).toBeVisible()
  await singing.goto("/admin")
  await expect(singing.getByRole("heading", { level: 1, name: "No access" })).toBeVisible()
  await singing.goto("/admin/rehearsals")
  await expect(singing.getByRole("heading", { level: 1, name: "No access" })).toBeVisible()
  await singing.goto("/admin/events/locations")
  await expect(singing.getByRole("heading", { level: 1, name: "No access" })).toBeVisible()
})

test("a member finds recent events and records actual attendance; a manager can correct it", async () => {
  const title = `Attendance concert ${run}`
  await singing.goto("/me")
  await expect(
    singing.getByRole("region", { name: "Sings", exact: true }).getByText("B1: can sing", { exact: true })
  ).toBeVisible()
  await expect(
    singing.getByRole("region", { name: "Sings", exact: true }).getByText("B2: not reported", { exact: true })
  ).toBeVisible()
  const result = await sql(
    `insert into event (title, type, status, participation_mode, audience_all, starts_at, ends_at)
     values ($1, 'Concert', 'Published', 'ResponseRequiredStrict', false, now() - interval '3 hours', now() - interval '1 hour') returning id`,
    [title]
  )
  const eventId = result.rows[0].id
  const choir = await sql(`select id from "group" where name = $1`, [choirName])
  await sql(`insert into event_target (event_id, group_id) values ($1, $2)`, [eventId, choir.rows[0].id])
  await sql(
    `insert into event_response (event_id, user_id, answer, responded_at)
     values ($1, $2, 'Yes', now() - interval '1 day')`,
    [eventId, singer.id]
  )
  const older = await sql(
    `insert into event (title, type, status, participation_mode, audience_all, starts_at, ends_at)
     select $1 || n, 'Concert', 'Published', 'ResponseRequiredStrict', false,
            now() - (n + 3) * interval '1 hour', now() - (n + 2) * interval '1 hour'
     from generate_series(1, 4) n returning id, title`,
    [`Past attendance ${run} `]
  )
  older.rows.sort((a, b) => a.title.localeCompare(b.title))
  for (const event of older.rows) {
    await sql(`insert into event_target (event_id, group_id) values ($1, $2)`, [event.id, choir.rows[0].id])
  }
  // Staff-recorded events are not reminders, regardless of whether the member reported.
  await sql(`insert into event_attendance (event_id, user_id, status, recorded_by) values ($1, $2, 'Present', $3)`, [
    older.rows[0].id,
    singer.id,
    admin.id
  ])

  await singing.goto("/")
  const widget = singing.getByRole("region", { name: "Report attendance" })
  await expect(widget.getByRole("link", { name: new RegExp(title) })).toBeVisible()
  await expect(widget.getByRole("img", { name: "Attendance not reported" })).toHaveCount(3)
  await expect(widget.getByRole("link", { name: new RegExp(older.rows[0].title) })).toHaveCount(0)
  await expect(widget.getByRole("link", { name: new RegExp(older.rows[3].title) })).toHaveCount(0)
  await widget.getByRole("link", { name: "All Events" }).click()

  await expect(singing.getByRole("button", { name: "Upcoming", exact: true })).toHaveAttribute("aria-pressed", "true")
  const pending = singing.getByRole("region", { name: "Report attendance" })
  await expect(
    pending.getByRole("link", { name: new RegExp(title) }).getByRole("img", { name: "Attendance not reported" })
  ).toBeVisible()
  await singing.getByRole("button", { name: "Previous", exact: true }).click()
  await expect(singing.getByRole("button", { name: "Previous", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(singing.getByRole("button", { name: "Upcoming", exact: true })).toHaveAttribute("aria-pressed", "false")
  await singing.getByRole("link", { name: new RegExp(title) }).click()
  await expect(singing.getByText("Were you there?", { exact: true })).toBeVisible()
  const yes = singing.getByRole("button", { name: "Yes", exact: true })
  const attendancePath = `**/api/v1/events/${eventId}/attendance`
  await singing.route(attendancePath, (route) => route.abort())
  await yes.click()
  await expect(singing.getByRole("alert")).toBeVisible()
  await expect(yes).toHaveAttribute("aria-pressed", "false")
  await singing.unroute(attendancePath)
  // Of two quick taps, the first is saved and the second isn't.
  const no = singing.getByRole("button", { name: "No", exact: true })
  const firstTap = Promise.withResolvers<void>()
  await singing.route(attendancePath, async (route) => {
    if (route.request().postDataJSON().status === "Absent") return route.abort()
    await firstTap.promise
    await route.continue()
  })
  await yes.click()
  await expect(yes).toHaveAttribute("aria-pressed", "true")
  await no.click()
  await expect(no).toHaveAttribute("aria-pressed", "true")
  firstTap.resolve()
  await expect(singing.getByRole("alert")).toBeVisible()
  await expect
    .poll(async () => (await sql(`select status from event_attendance where event_id = $1`, [eventId])).rows)
    .toEqual([{ status: "Present" }])
  await expect(yes).toHaveAttribute("aria-pressed", "true")
  await singing.unroute(attendancePath)

  // Once staff have recorded it, a tap is refused and the page shows their record instead.
  const recordedBy = (userId: string) =>
    sql(`update event_attendance set recorded_by = $2 where event_id = $1`, [eventId, userId])
  await recordedBy(admin.id)
  await no.click()
  await expect(singing.getByText("Recorded by staff", { exact: true })).toBeVisible()
  await expect(singing.getByRole("alert")).toBeVisible()
  await expect(no).toHaveCount(0)
  await recordedBy(singer.id)
  await expect(singing.getByRole("region", { name: "Manage participation" })).toHaveCount(0)
  await singing.goto("/")
  await expect(widget.getByRole("link", { name: new RegExp(title) })).toHaveCount(0)
  await expect(widget.getByRole("img", { name: "Attendance not reported" })).toHaveCount(3)
  await singing.goto(`/events/${eventId}`)
  await administering.goto(`/events/${eventId}`)
  const management = administering.getByRole("region", { name: "Manage participation" })
  await expect(management.getByRole("button", { name: "View responses", exact: true })).toBeVisible()
  await management.getByRole("button", { name: "Manage attendance", exact: true }).click()
  const row = administering.getByRole("dialog").getByRole("listitem").filter({ hasText: singer.name })
  // Hub may load the Events list ahead meanwhile, so only this Event's reads count.
  const eventReads: string[] = []
  administering.on("request", (request) => {
    if (request.method() === "GET" && request.url().includes(`/api/v1/events/${eventId}`))
      eventReads.push(request.url())
  })
  await expect(row.getByText("Self-reported", { exact: true })).toBeVisible()
  await expect(row.getByText("RSVP: Yes", { exact: true })).toHaveCount(0)
  await row.getByRole("button", { name: "Absent", exact: true }).click()
  await expect(row.getByRole("button", { name: "Absent", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(row.getByText("RSVP: Yes", { exact: true })).toBeVisible()
  // The saved record is enough; the roster isn't loaded again for every tap.
  expect(eventReads).toEqual([])
  await singing.reload()
  await expect(singing.getByText("Recorded by staff", { exact: true })).toBeVisible()
  await expect(singing.getByRole("button", { name: "Yes", exact: true })).toHaveCount(0)
  await singing.goto("/")
  await expect(widget.getByRole("link", { name: new RegExp(title) })).toHaveCount(0)
  await expect(widget.getByRole("img", { name: "Attendance not reported" })).toHaveCount(3)
  await widget.getByRole("link", { name: "All Events" }).click()
  await expect(singing.getByRole("link", { name: new RegExp(title) })).toHaveCount(0)
})

test("a manager's own attendance reaches the page when the roster closes before it is saved", async () => {
  const { rows } = await sql(
    `with gig as (select id from "group" where name = $2), past as (
       insert into event (title, type, status, participation_mode, audience_all, organiser_group_id, starts_at, ends_at)
       select $1, 'Concert', 'Published', 'ResponseRequiredStrict', false, id, now() - interval '3 hours', now() - interval '1 hour'
       from gig returning id
     )
     insert into event_target (event_id, group_id) select past.id, gig.id from past, gig returning event_id`,
    [`Own attendance ${run}`, gigName]
  )
  const eventId = rows[0].event_id
  await organising.goto(`/events/${eventId}`)
  await organising.getByRole("button", { name: "Manage attendance", exact: true }).click()
  const row = organising.getByRole("dialog").getByRole("listitem").filter({ hasText: organiser.name })
  const save = await holdBack(organising, `/api/v1/events/${eventId}/attendance`)
  await row.getByRole("button", { name: "Present", exact: true }).click()
  await organising.keyboard.press("Escape")
  await expect(organising.getByRole("dialog")).toHaveCount(0)
  const yes = organising.getByRole("button", { name: "Yes", exact: true })
  await expect(yes).toHaveAttribute("aria-pressed", "false")
  save()
  await expect(yes).toHaveAttribute("aria-pressed", "true")
})

test("both calendar periods are prefetched and scroll through further pages with filters", async () => {
  const choir = await sql(`select id from "group" where name = $1`, [choirName])
  for (const [period, direction] of [
    ["Future", 1],
    ["Past", -1]
  ] as const) {
    const inserted = await sql(
      `insert into event (title, type, status, participation_mode, audience_all, starts_at, ends_at)
       select $1 || ' ' || number, 'Meeting', 'Published', 'None', false,
              now() + $2 * (number + 30) * interval '1 day',
              now() + $2 * (number + 30) * interval '1 day' + interval '1 hour'
       from generate_series(1, 21) number returning id`,
      [`${period} calendar ${run}`, direction]
    )
    for (const row of inserted.rows)
      await sql(`insert into event_target (event_id, group_id) values ($1, $2)`, [row.id, choir.rows[0].id])
  }
  await singing.setViewportSize({ width: 390, height: 844 })
  const periods = new Set<string | null>()
  const recordPeriod = (response: Response) => {
    const url = new URL(response.url())
    if (url.pathname === "/api/v1/events" && url.searchParams.get("type") === "Meeting" && response.ok())
      periods.add(url.searchParams.get("when"))
  }
  singing.on("response", recordPeriod)
  await singing.goto("/events?type=Meeting")
  await expect(singing.getByRole("button", { name: "Upcoming", exact: true })).toHaveAttribute("aria-pressed", "true")
  expect(periods).toEqual(new Set(["upcoming", "recent"]))
  singing.off("response", recordPeriod)
  await expect(singing.getByRole("button", { name: /^Type:/ })).toBeVisible()
  await expect(singing.getByText(`Future calendar ${run} 21`, { exact: true })).toHaveCount(0)
  await singing.getByText(`Future calendar ${run} 20`, { exact: true }).scrollIntoViewIfNeeded()
  await expect(singing.getByText(`Future calendar ${run} 21`, { exact: true })).toBeVisible()

  // The previous period was fetched before the first view appeared.
  await singing.getByRole("button", { name: "Previous", exact: true }).click()
  await expect(singing.getByRole("button", { name: "Previous", exact: true })).toHaveAttribute("aria-pressed", "true")
  await expect(singing.getByRole("button", { name: /^Type:/ })).toBeVisible()
  await expect(singing.getByText(`Past calendar ${run} 1`, { exact: true })).toBeVisible()
  await expect(singing.getByText(`Past calendar ${run} 21`, { exact: true })).toHaveCount(0)
  await singing.getByText(`Past calendar ${run} 20`, { exact: true }).scrollIntoViewIfNeeded()
  await expect(singing.getByText(`Past calendar ${run} 21`, { exact: true })).toBeVisible()

  // Reselecting the already open list scrolls it without clearing its past/type filters or navigating.
  const pane = singing.locator('[data-scroll-restoration-id="page"]')
  const scrollTop = () => pane.evaluate((element) => element.scrollTop)
  const quick = singing.getByRole("navigation", { name: "Quick access" })
  const expand = quick.getByRole("button", { name: "Show quick access" })
  const tab = quick.getByRole("link", { name: "Events" })
  await expect.poll(scrollTop).toBeGreaterThan(100)
  const url = singing.url()
  const key = () => singing.evaluate(() => history.state.__TSR_key as string)
  const entryKey = await key()
  await expect(expand).toBeVisible()
  await expand.click()
  await expect(tab).toBeVisible()
  expect(await scrollTop()).toBeGreaterThan(100)
  await tab.hover()
  const box = await tab.boundingBox()
  if (!box) throw new Error("Missing Events tab")
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  // Ending a drag on the current slot is not an ordinary click.
  await singing.mouse.move(x, y)
  await singing.mouse.down()
  await singing.mouse.move(x + 25, y)
  await singing.mouse.move(x, y)
  await singing.mouse.up()
  expect(await scrollTop()).toBeGreaterThan(100)
  expect(await key()).toBe(entryKey)
  // Allow the drag hook's stray-click guard to elapse, then tap normally.
  await singing.waitForTimeout(350)
  const requests: string[] = []
  const countEvents = (request: Request) => {
    if (new URL(request.url()).pathname === "/api/v1/events") requests.push(request.url())
  }
  singing.on("request", countEvents)
  await tab.click()
  await expect.poll(scrollTop).toBe(0)
  expect(singing.url()).toBe(url)
  expect(await key()).toBe(entryKey)
  expect(await singing.evaluate(() => window.scrollY)).toBe(0)
  expect(requests).toEqual([])
  await tab.click()
  expect(await scrollTop()).toBe(0)
  expect(await key()).toBe(entryKey)
  singing.off("request", countEvents)
})
