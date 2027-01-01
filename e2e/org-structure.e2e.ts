import { randomUUID } from "node:crypto"
import { type Browser, expect, type Page, test } from "@playwright/test"
import { addSection, fixtures, primaryNavigation, signIn, sql } from "./support"

const { admin, alto } = fixtures

// Sign-in is rate limited in the stack, so the journeys share the Admin's one signed-in page.
test.describe.configure({ mode: "serial" })

// A Choir and a person of this run's own, so a stack that ran the journeys before holds none of the same name.
const run = Date.now().toString(36)
const choirName = `OJ${run}`
const personId = randomUUID()
const personName = `Placed Pia ${run}`
const groupName = `Journey group ${run}`
const gigGroupName = `Journey gig ${run}`
const dirigentName = `Leading Lo ${run}`
const gigSingerName = `Gigging Gun ${run}`

/** Picks a day in the date picker of the named field. */
async function pickDay(page: Page, label: string, day: string, { previousMonth = false } = {}) {
  await page.getByRole("button", { name: new RegExp(`^${label}\\b`) }).click()
  const popover = page.locator('[data-slot="popover-content"]')
  if (previousMonth) await popover.getByRole("button", { name: /previous month/i }).click()
  await popover
    .getByRole("gridcell")
    .filter({ hasText: new RegExp(`^${day}$`) })
    .getByRole("button")
    .click()
  await expect(popover).toBeHidden()
}

let administering: Page

async function signedInPage(browser: Browser, user: { email: string }) {
  const page = await (await browser.newContext()).newPage()
  await signIn(page, user)
  return page
}

async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

/** The Organisational year that starts next, as the year stepper labels it: 27/28. */
function nextYearLabel() {
  const today = new Date()
  const current = today.getUTCMonth() >= 6 ? today.getUTCFullYear() : today.getUTCFullYear() - 1
  const next = current + 1
  return `${String(next).slice(-2)}/${String(next + 1).slice(-2)}`
}

test.beforeAll(async ({ browser }) => {
  // A Choir that sings in divisions, as MK and DK do, and someone who sings nowhere yet.
  const choir = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [choirName])
  const choirId = choir.rows[0].id
  await sql(`insert into choir (group_id) values ($1)`, [choirId])
  for (const voice of ["S1", "S2", "A1", "A2"]) await addSection(choirId, voice)
  await sql(`insert into "user" (id, name, email, email_verified) values ($1, $2, $3, true)`, [
    personId,
    personName,
    `placed-${run}@example.test`
  ])
  const gigSinger = randomUUID()
  await sql(`insert into "user" (id, name, email, email_verified) values ($1, $2, $3, true)`, [
    gigSinger,
    gigSingerName,
    `gig-${run}@example.test`
  ])
  await sql(`insert into voice_capability (user_id, voice) values ($1, 'S1'), ($1, 'S2')`, [gigSinger])
  await sql(`insert into "user" (id, name, email, email_verified) values ($1, $2, $3, true)`, [
    randomUUID(),
    dirigentName,
    `dirigent-${run}@example.test`
  ])
  administering = await signedInPage(browser, admin)
})

test.afterAll(async () => {
  await administering.context().close()
})

test("an Admin sees why placement is unavailable without Choirs", async () => {
  const page = administering
  const roster = "**/api/v1/organisation/choirs"
  await page.route(roster, async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), choirs: [] } })
  })
  try {
    await page.goto("/admin/choirs")
    await expect(page.getByText("To place singers, first set up a Choir with Sections.")).toBeVisible()
    await expect(page.getByText(personName, { exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: `Place ${personName}` })).toHaveCount(0)
  } finally {
    // The page may be refetching. Wait for that answer, which unroute would leave without a handler.
    await page.unrouteAll({ behavior: "wait" })
  }
})

test("an Admin places a singer in a Choir and changes their Voice", async () => {
  const page = administering
  await page.goto("/admin")
  await page.getByRole("link", { name: /Choirs and voices/ }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Choirs and voices" })).toBeVisible()

  await page.getByRole("searchbox", { name: "Search singers" }).fill(personName)
  await page.getByRole("button", { name: `Place ${personName}` }).click()
  const placing = page.getByRole("dialog", { name: `Place ${personName}` })
  await choose(page, "Choir", choirName)
  await choose(page, "Voice", `${choirName}S1`)
  await placing.getByRole("button", { name: "Place" }).click()
  await expect(placing).toBeHidden()
  await expect(page.getByRole("button", { name: `Place ${personName}` })).toHaveCount(0)

  const column = page.locator('[data-slot="card"]').filter({ has: page.getByText(choirName, { exact: true }) })
  await column.getByRole("button", { name: personName }).click()
  const sheet = page.getByRole("dialog", { name: personName })
  await expect(sheet.getByRole("heading", { name: `${choirName}S1` })).toBeVisible()

  await sheet.getByRole("button", { name: "Change Voice" }).click()
  const changing = page.getByRole("dialog", { name: `Change ${personName}'s Voice` })
  await choose(page, "Voice", `${choirName}S2`)
  await expect(changing.getByText(`Moves to ${choirName}S2.`)).toBeVisible()
  await changing.getByRole("button", { name: "Change Voice" }).click()
  await expect(changing).toBeHidden()
  await expect(sheet.getByRole("heading", { name: `${choirName}S2` })).toBeVisible()
})

test("an Admin reads in the change log who changed it, and what it was before", async () => {
  const page = administering
  await page.goto("/admin")
  await page.getByRole("link", { name: "Change log" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Change log" })).toBeVisible()
  await page.getByLabel("Member", { exact: true }).selectOption({ label: personName })
  await expect(page).toHaveURL(new RegExp(`member=${personId}`))

  // Placed in the Choir and its Section. The Voice change began the same day, so it corrected the Section.
  const entries = page.getByRole("main").getByRole("listitem")
  await expect(entries).toHaveCount(3)
  const latest = entries.first()
  await expect(latest.getByRole("deletion")).toContainText(`${choirName}S1`)
  await expect(latest.getByRole("insertion")).toContainText(`${choirName}S2`)
  await expect(latest).toContainText(`By ${admin.name}`)
})

test("an Admin fills a Board Position for next year and leaves it vacant again", async () => {
  const page = administering
  await page.goto("/admin")
  await page.getByRole("link", { name: /^Board/ }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible()
  await page.getByRole("link", { name: "Next year" }).click()
  const year = nextYearLabel()
  await expect(page.getByText(`${year} · next`)).toBeVisible()

  const position = `Treasurer · ${year}`
  await page.getByRole("button", { name: `Fill: ${position}` }).click()
  const filling = page.getByRole("dialog", { name: position })
  await filling.getByRole("searchbox", { name: "Person" }).fill(personName)
  await filling.getByRole("radio", { name: new RegExp(personName) }).check()
  await filling.getByRole("button", { name: "Plan" }).click()
  await expect(filling).toBeHidden()

  const card = page.locator('[data-slot="card"]').filter({ hasText: "Treasurer" })
  await expect(card.getByText(personName)).toBeVisible()
  await expect(card.getByText("Planned")).toBeVisible()

  await card.getByRole("button", { name: "Remove" }).click()
  const removing = page.getByRole("dialog", { name: `Remove ${personName} from ${position}?` })
  await removing.getByRole("button", { name: "Remove" }).click()
  await expect(removing).toBeHidden()
  await expect(card.getByText("Vacant")).toBeVisible()
  await expect(card.getByText(personName)).toHaveCount(0)
})

test("an Admin sees each Choir's Positions, this year's and next, and the Section parents", async () => {
  const page = administering
  await page.goto("/admin")
  await page.getByRole("link", { name: /Choir Positions/ }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Choir Positions" })).toBeVisible()
  const card = page.locator('[data-slot="card"]').filter({ has: page.getByText(choirName, { exact: true }) })
  await expect(card.getByRole("button", { name: `Fill: Conductor, ${choirName}` })).toBeVisible()
  await expect(card.getByText(new RegExp(`Choir Concertmaster · ${nextYearLabel()}`))).toBeVisible()
  await expect(page.getByRole("heading", { level: 2, name: "Föräldramötet" })).toBeVisible()
  await expect(page.getByText(`${choirName}S2`, { exact: true })).toBeVisible()
})

test("an Admin appoints a Dirigent, who sings in no Choir and is missing no Section", async () => {
  const page = administering
  await page.getByRole("button", { name: `Fill: Conductor, ${choirName}` }).click()
  const filling = page.getByRole("dialog", { name: `Conductor, ${choirName}` })
  const pick = async (name: string) => {
    await filling.getByRole("searchbox", { name: "Person" }).fill(name)
    await filling.getByRole("radio", { name: new RegExp(name) }).check()
    await filling.getByRole("button", { name: "Appoint" }).click()
  }
  await pick(personName)
  await expect(filling.getByText("A Conductor sings in no Choir")).toBeVisible()
  await pick(dirigentName)
  await expect(filling).toBeHidden()

  await page.goto("/admin/choirs")
  const column = page.locator('[data-slot="card"]').filter({ has: page.getByText(choirName, { exact: true }) })
  const leads = column.locator("section").filter({ has: page.getByRole("heading", { name: "Conductor" }) })
  await expect(leads.getByRole("button", { name: dirigentName })).toBeVisible()
  await expect(column.getByText("Without a Section")).toHaveCount(0)
  await expect(column.getByText("1 singer", { exact: true })).toBeVisible()
})

test("an Admin creates a group, adds a committee member and takes them out again", async () => {
  const page = administering
  await page.goto("/admin")
  await page.getByRole("link", { name: /^Committees/ }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Committees" })).toBeVisible()

  await page.getByRole("button", { name: "New group" }).click()
  const creating = page.getByRole("dialog", { name: "New group" })
  await creating.getByLabel("Name").fill(groupName)
  await creating.getByRole("button", { name: "Create group" }).click()
  await expect(creating).toBeHidden()
  await page.getByRole("navigation", { name: "Committees" }).getByRole("link", { name: groupName }).click()
  await expect(page.getByRole("heading", { level: 2, name: groupName })).toBeVisible()

  await page.getByRole("button", { name: "Add members" }).click()
  const adding = page.getByRole("dialog", { name: `Add to ${groupName}` })
  await adding.getByRole("searchbox", { name: "People" }).fill(personName)
  await adding.getByRole("checkbox", { name: new RegExp(personName) }).check()
  await adding.getByRole("button", { name: "Add" }).click()
  await expect(adding).toBeHidden()
  await expect(page.getByRole("heading", { level: 3, name: "1 member" })).toBeVisible()

  await page.getByRole("button", { name: `Remove ${personName} from ${groupName}` }).click()
  const removing = page.getByRole("dialog", { name: `Remove ${personName} from ${groupName}?` })
  await removing.getByRole("button", { name: "Remove" }).click()
  await expect(removing).toBeHidden()
  await expect(page.getByRole("heading", { level: 3, name: "No members" })).toBeVisible()
})

test("an Admin records and corrects a past membership in a member's history, which archiving the Group keeps", async () => {
  const page = administering
  const editHistory = async () => {
    await page.goto(`/members/${personId}/history`)
    await expect(page.getByRole("heading", { level: 1, name: personName })).toBeVisible()
    await page.getByRole("button", { name: "Edit history" }).click()
  }
  const record = page.getByRole("button", { name: new RegExp(groupName) })
  const correcting = page.getByRole("dialog", { name: `Correct ${groupName}` })

  await editHistory()
  await expect(record).toHaveCount(0)
  await page.getByRole("button", { name: "Record a period" }).click()
  await page.getByRole("button", { name: /^Gig group or other group/ }).click()
  const recording = page.getByRole("dialog", { name: "Add missing gig group or other group" })
  await choose(page, "Group", groupName)
  await pickDay(page, "First day", "10", { previousMonth: true })
  await pickDay(page, "Last day", "12", { previousMonth: true })
  await recording.getByRole("button", { name: "Add", exact: true }).click()
  await expect(recording).toBeHidden()
  await expect(record).toContainText(/\b10\b.*–.*\b12\b/)

  await record.click()
  await pickDay(page, "Last day", "20")
  await correcting.getByRole("button", { name: "Save" }).click()
  await expect(correcting).toBeHidden()
  await expect(record).toContainText(/\b10\b.*–.*\b20\b/)

  await page.goto("/admin/committees")
  const committees = page.getByRole("navigation", { name: "Committees" })
  await committees.getByRole("link", { name: groupName }).click()
  await page.getByRole("button", { name: "Archive", exact: true }).click()
  const archiving = page.getByRole("dialog", { name: `Archive ${groupName}?` })
  await archiving.getByRole("button", { name: "Archive" }).click()
  await expect(archiving).toBeHidden()
  await expect(committees.getByRole("link", { name: groupName })).toHaveCount(0)

  // What ended before the Group was archived stays in the history, and can still be corrected.
  await editHistory()
  await record.click()
  await pickDay(page, "Last day", "15")
  await correcting.getByRole("button", { name: "Save" }).click()
  await expect(correcting).toBeHidden()
  await expect(record).toContainText(/\b10\b.*–.*\b15\b/)
})

test("an Admin checks a plan for a member's history and approves a part of it", async () => {
  const page = administering
  const entry = { kind: "committee", source: "Annual meeting, §12" }
  const plan = {
    version: 1,
    person: "Someone Else",
    entries: [
      { ...entry, committee: "tour-committee", year: 1991 },
      { ...entry, committee: "social-committee", year: 1992 },
      { kind: "position", position: "stamforalder", in: "KKA", startDate: "1991-09-01", source: "Own request" }
    ]
  }
  await page.goto(`/members/${personId}/history`)
  await page.getByRole("button", { name: "Edit history" }).click()
  await page.getByRole("button", { name: "Add from plan" }).click()
  const text = page.getByRole("textbox", { name: "Plan" })
  const check = page.getByRole("button", { name: "Check plan" })
  await text.fill(JSON.stringify({ ...plan, version: 2 }))
  await check.click()
  await expect(page.getByRole("alert")).toContainText("version")
  await text.fill(JSON.stringify(plan))
  await check.click()

  const reviewing = page.getByRole("dialog", { name: `Review plan for ${personName}` })
  await expect(reviewing.getByRole("alert")).toContainText("The plan is for Someone Else")
  await expect(reviewing.getByRole("region", { name: /^Can't be added/ })).toContainText("Section Parent")
  await reviewing.getByRole("checkbox", { name: /Party committee/ }).uncheck()
  await reviewing.getByRole("button", { name: "Approve and add 1" }).click()
  await expect(reviewing).toBeHidden()
  await expect(page.getByRole("button", { name: /Tour committee 91\/92/ })).toBeVisible()
  await expect(page.getByRole("button", { name: /Party committee 92\/93/ })).toHaveCount(0)
})

test("an Admin creates a gig group and refills its line-up", async () => {
  const page = administering
  await page.goto("/admin")
  await page.getByRole("link", { name: /^Gig groups/ }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Gig groups" })).toBeVisible()
  await page.getByRole("button", { name: "Create gig group" }).click()
  const creating = page.getByRole("dialog", { name: "Create gig group" })
  await creating.getByLabel("Name").fill(gigGroupName)
  await creating.getByRole("button", { name: "Create group" }).click()
  await expect(creating).toBeHidden()
  await page.getByRole("link", { name: gigGroupName }).click()
  await expect(page.getByRole("heading", { level: 1, name: gigGroupName })).toBeVisible()

  const column = (voice: string) => page.getByRole("region", { name: voice, exact: true })
  const save = async () => {
    await page.getByRole("button", { name: "Save line-up" }).click()
    await expect(page.getByRole("button", { name: "Edit line-up" })).toBeVisible()
  }
  await page.getByRole("button", { name: "Edit line-up" }).click()
  await page.getByRole("button", { name: "Add S1" }).click()
  const joining = page.getByRole("dialog", { name: "Add S1" })
  await joining.getByRole("checkbox", { name: new RegExp(gigSingerName) }).check()
  await joining.getByRole("button", { name: "Add" }).click()
  await save()
  await expect(column("S1").getByRole("link", { name: gigSingerName })).toBeVisible()

  await page.getByRole("button", { name: "Edit line-up" }).click()
  await page.getByRole("combobox", { name: `Voice of ${gigSingerName}` }).selectOption("S2")
  await save()
  await expect(column("S2").getByRole("link", { name: gigSingerName })).toBeVisible()
  await expect(column("S1").getByRole("link", { name: gigSingerName })).toHaveCount(0)

  await page.getByRole("button", { name: "Edit line-up" }).click()
  await page.getByRole("button", { name: `Take out ${gigSingerName}` }).click()
  await save()
  await expect(page.getByRole("link", { name: gigSingerName })).toHaveCount(0)
})

test("the history of a member who does not exist is not found", async () => {
  await administering.goto(`/members/${randomUUID()}/history`)
  await expect(administering.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible()
})

test("a member who is not an Admin is refused the organisation pages", async ({ page }) => {
  await signIn(page, alto)
  // The refusal is an expected outcome, not a failure the router reports.
  const reported: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") reported.push(message.text())
  })
  // The Admin overview may contain a rehearsal-only tile for authorised schedulers.
  for (const path of [
    "/admin/choirs",
    "/admin/board",
    "/admin/choir-positions",
    "/admin/committees",
    "/admin/gig-groups",
    "/admin/change-log",
    `/admin/gig-groups/${randomUUID()}`
  ]) {
    await page.goto(path)
    await expect(page.getByRole("heading", { level: 1, name: "No access" })).toBeVisible()
    await expect(primaryNavigation(page)).toBeVisible()
  }
  expect(reported.filter((text) => /route match|ForbiddenError|error boundary/i.test(text))).toEqual([])
})
