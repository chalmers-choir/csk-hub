import { expect, test } from "@playwright/test"
import { fixtures, signIn, sql } from "./support"

let targetGroupId: string | undefined

test.afterEach(async () => {
  // A fixture must not change another worker's badge or leave its own worker's later journeys unread.
  if (!targetGroupId) return
  await sql("delete from post where id in (select post_id from post_target where group_id = $1)", [targetGroupId])
  await sql("delete from choir_placement where choir_id = $1", [targetGroupId])
  await sql("delete from choir where group_id = $1", [targetGroupId])
  await sql('delete from "group" where id = $1', [targetGroupId])
  targetGroupId = undefined
})

test("the personal feed pages unread posts first and moves a read post into chronological order", async ({ page }) => {
  const keyword = `unreadpaging${Date.now().toString(36)}`
  const { listener, author } = fixtures
  // The runner allocates a different listener to every parallel worker. Target just this
  // worker's dedicated group rather than all CSK, so other News journeys remain isolated.
  const group = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [keyword])
  targetGroupId = group.rows[0].id
  await sql("insert into choir (group_id) values ($1)", [targetGroupId])
  await sql("insert into choir_placement (user_id, choir_id, start_date) values ($1, $2, '2020-01-01')", [
    listener.id,
    targetGroupId
  ])
  const body = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "A pagination fixture." }] }]
  }
  const inserted = await sql(
    `with fixture as (select gen_random_uuid() id, $1 || ' ' || number title, $2::jsonb body, now() - number * interval '1 second' at
     from generate_series(1, 23) as number), inserted as (
       insert into post(id, original_locale, author_id, audience_all, status, published_at, first_published_at)
       select id, 'en', $3, false, 'Published', at, at from fixture returning id)
     insert into post_content(post_id, locale, title, body)
     select fixture.id, 'en', title, body from fixture join inserted using (id) returning post_id as id, title`,
    [keyword, JSON.stringify(body), author.id]
  )
  for (const { id } of inserted.rows)
    await sql("insert into post_target (post_id, group_id) values ($1, $2)", [id, targetGroupId])
  const newest = inserted.rows.find((row) => row.title === `${keyword} 1`)
  await sql("insert into post_read (post_id, user_id) values ($1, $2)", [newest.id, listener.id])
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, listener)
  await page.goto("/")
  const comingUp = page
    .locator("[data-slot=card]")
    .filter({ has: page.getByRole("heading", { name: "Coming up", exact: true }) })
  const latestNews = page
    .locator("[data-slot=card]")
    .filter({ has: page.getByRole("heading", { name: "Latest news", exact: true }) })
  await expect(comingUp).toBeVisible()
  await expect(latestNews).toBeVisible()
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    const upcomingBounds = await comingUp.boundingBox()
    const newsBounds = await latestNews.boundingBox()
    if (!upcomingBounds || !newsBounds) throw new Error("Missing Home widgets")
    expect(newsBounds.x).toBe(upcomingBounds.x)
    expect(newsBounds.width).toBe(upcomingBounds.width)
    expect(newsBounds.y).toBeGreaterThan(upcomingBounds.y + upcomingBounds.height)
  }
  await page.goto(`/news?query=${keyword}`)
  const unread = page.getByRole("heading", { name: "Unread", exact: true })
  const read = page.getByRole("heading", { name: "Read", exact: true })
  const titles = () => page.getByRole("listitem").filter({ hasText: keyword }).locator("[data-slot=card-title]")
  await expect(unread).toBeVisible()
  await expect(read).toHaveCount(0)
  await expect(titles().first()).toHaveText(`${keyword} 2`)
  await expect(page.getByText(`${keyword} 1`, { exact: true })).toHaveCount(0)
  await page.getByText(`${keyword} 21`, { exact: true }).scrollIntoViewIfNeeded()
  await expect(read).toBeVisible()
  await expect(titles()).toHaveCount(23)
  await expect(titles().last()).toHaveText(`${keyword} 1`)

  await page.getByText(`${keyword} 2`, { exact: true }).click()
  await expect(page.getByRole("heading", { level: 1, name: `${keyword} 2` })).toBeVisible()
  await page.goto(`/news?query=${keyword}`)
  await expect(titles().first()).toHaveText(`${keyword} 3`)
  await page.getByText(`${keyword} 22`, { exact: true }).scrollIntoViewIfNeeded()
  await expect(read).toBeVisible()
  await expect(titles()).toHaveCount(23)
  await expect(titles().last()).toHaveText(`${keyword} 2`)
  await expect(page.getByText(`${keyword} 2`, { exact: true })).toHaveCount(1)

  await sql(
    "insert into post_read (post_id, user_id) select post_id, $1 from post_content where title like $2 on conflict do nothing",
    [listener.id, `${keyword} %`]
  )
  await page.reload()
  await expect(titles().first()).toHaveText(`${keyword} 1`)
  await expect(unread).toHaveCount(0)
  await expect(read).toHaveCount(0)
})
