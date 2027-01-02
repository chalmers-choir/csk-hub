import { expect, test } from "@playwright/test"
import { ensureCommittee, fixtures, primaryNavigation, signIn, sql } from "./support"

test("a choir gigmaster sees only the gig Admin pages and can manage an existing group", async ({ page }) => {
  const { tenor } = fixtures
  const key = Date.now().toString(36)
  const name = `Coordinator gig ${key}`
  const {
    rows: [choir]
  } = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [`Coordinator choir ${key}`])
  const {
    rows: [gig]
  } = await sql(`insert into "group" (name, type) values ($1, 'gig-group') returning id`, [name])
  await ensureCommittee("gig-committee")
  try {
    await sql(`insert into choir (group_id) values ($1)`, [choir.id])
    await sql(
      `insert into choir_placement (user_id, choir_id, start_date) values ($1, $2, (now() at time zone 'Europe/Stockholm')::date)`,
      [tenor.id, choir.id]
    )
    await sql(
      `insert into position_appointment (user_id, position_code, context_group_id, start_date, end_date, organisation_year)
       select $1, 'choir-gigmastare', $2, today,
          (date_trunc('year', today - interval '6 months') + interval '18 months')::date,
          extract(year from today - interval '6 months')::int
       from (select (now() at time zone 'Europe/Stockholm')::date as today) dates`,
      [tenor.id, choir.id]
    )
    let overviewRequests = 0
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/v1/admin/overview") overviewRequests++
    })
    await signIn(page, tenor)
    await expect(
      page.getByRole("navigation", { name: "Home shortcuts" }).getByRole("link", { name: "Admin", exact: true })
    ).toBeVisible()
    await primaryNavigation(page).getByRole("link", { name: "Admin" }).click()
    const main = page.getByRole("main")
    await expect(main.getByRole("link", { name: /^Gig groups/ })).toBeVisible()
    await expect(main.getByRole("link", { name: "Gigs", exact: true })).toBeVisible()
    expect(overviewRequests).toBe(0)
    await expect(
      main.getByRole("link", {
        name: /^(Board|Concerts|Social events|Members|Choirs|Rehearsal schedule|OIDC clients|Notifications|All Events|All Posts)$/
      })
    ).toHaveCount(0)
    await main.getByRole("link", { name: /^Gig groups/ }).click()
    await page.getByRole("link", { name }).click()
    await expect(page.getByRole("button", { name: "Edit line-up" })).toBeVisible()
    await page.goto("/admin/board")
    await expect(page.getByRole("heading", { level: 1, name: "No access" })).toBeVisible()
  } finally {
    await sql(`delete from position_appointment where context_group_id = $1`, [choir.id])
    await sql(`delete from choir_placement where choir_id = $1`, [choir.id])
    await sql(`delete from choir where group_id = $1`, [choir.id])
    await sql(`delete from "group" where id in ($1, $2)`, [choir.id, gig.id])
  }
})
