import { readFileSync } from "node:fs"
import { expect, type Locator, type Page } from "@playwright/test"
import { Client } from "pg"
import { E2E_ORIGIN, E2E_PASSWORD, type E2EFixtures } from "./fixtures"

export function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is unset. Run the journeys with \`bun run test:e2e\`.`)
  return value
}

/** This worker's own fixture Users: Playwright numbers its concurrent workers from 0. */
export const fixtures: E2EFixtures = (() => {
  const sets: E2EFixtures[] = JSON.parse(readFileSync(required("E2E_FIXTURES"), "utf8"))
  const set = sets[Number(process.env.TEST_PARALLEL_INDEX ?? 0)]
  if (!set)
    throw new Error(
      `The runner seeded ${sets.length} fixture sets for more workers. Pass --workers to \`bun run test:e2e\`.`
    )
  return set
})()

/** The header's links on a desktop-sized window. */
export const primaryNavigation = (page: Page) => page.getByRole("navigation", { name: "Primary navigation" })

/** Loading placeholders: a page opened from cache or after a preload shows none. */
export const skeletons = (page: Page) => page.locator('[data-slot="skeleton"]')

/** Makes the browser's own locale choice, as the locale switcher would. */
export async function chooseLocale(page: Page, locale: "sv" | "en" | "de") {
  await page.context().addCookies([{ name: "LOCALE", value: locale, url: E2E_ORIGIN }])
}

/** Clicks a button that calls Better Auth, waiting out its rate limits on the stack. */
export async function submitRateLimited(page: Page, button: Locator, path: string) {
  for (let attempt = 1; ; attempt++) {
    const answered = page.waitForResponse((response) => new URL(response.url()).pathname.startsWith(path))
    await button.click()
    const response = await answered
    if (response.status() !== 429 || attempt === 5) return response
    await page.waitForTimeout(Number(response.headers()["x-retry-after"] ?? 10) * 1000)
  }
}

const englishLogin = { identifier: "Email or username", password: "Password", submit: "Sign in" }

/** Fills in and sends the login form, in English unless given another locale's labels. */
export async function submitLogin(page: Page, identifier: string, password = E2E_PASSWORD, labels = englishLogin) {
  await page.getByLabel(labels.identifier).fill(identifier)
  await page.getByLabel(labels.password, { exact: true }).fill(password)
  const button = page.getByRole("button", { name: labels.submit, exact: true })
  return submitRateLimited(page, button, "/api/auth/sign-in")
}

/** Signs in through the login screen, in English, as a member would. */
export async function signIn(page: Page, user: { email: string }) {
  await chooseLocale(page, "en")
  await page.goto("/login")
  await submitLogin(page, user.email)
  await expect(page).not.toHaveURL(/\/login/)
}

/** Runs SQL against the journey database, standing in for another Admin's change or an email link. */
export async function sql(text: string, values: unknown[] = []) {
  const client = new Client({ connectionString: required("E2E_DATABASE_URL") })
  await client.connect()
  try {
    return await client.query(text, values)
  } finally {
    await client.end()
  }
}

/**
 * Adds a Section with its Voice in one statement, as Hub does. A Section that is without its Voice for even a moment
 * breaks every form that lists Groups, in journeys running at the same time.
 */
export async function addSection(choirId: string, voice: string): Promise<string> {
  const { rows } = await sql(
    `with created as (insert into "group" (type, choir_id) values ('section', $1) returning id)
     insert into section (group_id, voice) select id, $2::voice from created returning group_id`,
    [choirId, voice]
  )
  return rows[0].group_id
}

/** Marks the document, so a later check can tell that the page never reloaded. */
export function mark(page: Page) {
  return page.evaluate(() => Object.assign(window, { journeyMarker: "same document" }))
}

/** The mark `mark` left, if the page has not reloaded since. */
export function marker(page: Page) {
  return page.evaluate(() => (window as unknown as { journeyMarker?: string }).journeyMarker)
}

/** Holds back the API's answers for `path` until the returned function is called. */
export async function holdBack(page: Page, path: string) {
  const released = Promise.withResolvers<void>()
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      await released.promise
      await route.continue()
    }
  )
  return released.resolve
}

const currentYear = `extract(year from (now() at time zone 'Europe/Stockholm') - interval '6 months')::int`

/** This year's committee of a type, which there is only one of. */
export async function ensureCommittee(type: string) {
  await sql(
    `insert into "group" (type, organisation_year) values ($1::text::group_type, ${currentYear}) on conflict do nothing`,
    [type]
  )
}

/** Makes the user a member of this year's committee. */
export async function joinCommittee(userId: string, type: string) {
  await ensureCommittee(type)
  await sql(
    `insert into direct_membership (user_id, group_id, start_date, end_date)
     select $1, id, make_date(organisation_year, 7, 1), make_date(organisation_year + 1, 7, 1)
     from "group" where type = $2::text::group_type and organisation_year = ${currentYear}`,
    [userId, type]
  )
}

export async function leaveCommittee(userId: string, type: string) {
  await sql(
    `delete from direct_membership using "group" g where g.id = group_id and user_id = $1 and g.type = $2::text::group_type`,
    [userId, type]
  )
}
