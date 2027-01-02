import { expect } from "@playwright/test"
import { holdBack, signIn, sql } from "./support"
import { test } from "./user-fixtures"

/** A Group of its own, so that what a journey publishes stays out of everyone else's News and calendar. */
async function groupOf(userId: string) {
  const { rows } = await sql(`insert into "group" (name, type) values ($1, 'gig-group') returning id`, [
    `References ${crypto.randomUUID()}`
  ])
  await sql(
    `insert into direct_membership (user_id, group_id, start_date, voice) values ($1, $2, '2020-01-01', 'B2')`,
    [userId, rows[0].id]
  )
  return rows[0].id as string
}

async function publishedEvent(title: string, groupId: string) {
  const { rows } = await sql(
    `insert into event (title, type, status, participation_mode, audience_all, starts_at, ends_at)
     values ($1, 'Meeting', 'Published', 'None', false, now() + interval '1 day', now() + interval '2 days')
     returning id`,
    [title]
  )
  await sql(`insert into event_target (event_id, group_id) values ($1, $2)`, [rows[0].id, groupId])
  return rows[0].id as string
}

test("a Post mentions a member chosen by keyboard and shows a linked Event as a card", async ({ page, users }) => {
  const alto = await users.create("Mentioning Alto")
  const tenor = await users.create("Mentioned Tenor")
  const title = `Autumn plans ${crypto.randomUUID()}`
  const eventTitle = `Autumn gathering ${crypto.randomUUID()}`
  const eventId = await publishedEvent(eventTitle, await groupOf(alto.id))
  await signIn(page, alto)
  await page.goto("/news/new?publisher=personal")
  await page.getByLabel("Title").fill(title)
  const body = page.getByRole("textbox", { name: "Post", exact: true })
  await body.click()
  // The picker has the labels already. Neither selection should wait for the reference resolver.
  const resume = await holdBack(page, "/api/v1/references/resolve")
  await page.keyboard.type(`@${tenor.name}`)
  await expect(page.getByRole("option", { name: new RegExp(tenor.username) })).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(body.locator("[data-mention]")).toHaveAttribute("data-mention", tenor.name)
  await page.keyboard.type("has the details.")
  await page.keyboard.press("Enter")
  await page.keyboard.type(`/events/${eventTitle}`)
  await expect(page.getByRole("option", { name: new RegExp(eventTitle) })).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(body.locator("[data-reference-title]")).toHaveAttribute("data-reference-title", eventTitle)
  resume()
  await page.getByRole("button", { name: "Save draft" }).click()
  await expect(
    page
      .getByRole("button", { name: "Edit draft" })
      .or(page.getByText(/^Saved/u))
      .first()
  ).toBeVisible()

  await sql("update post set status = 'Published', published_at = now(), first_published_at = now() where title = $1", [
    title
  ])
  await page.goto("/news")
  const feedCard = page.getByRole("link", { name: new RegExp(title) })
  await expect(feedCard).toContainText(`@${tenor.name} has the details.`)
  await expect(feedCard).toContainText(eventTitle)
  await expect(feedCard).not.toContainText(eventId)
  await feedCard.click()
  await expect(page.getByRole("link", { name: `@${tenor.name}` })).toHaveAttribute("href", `/members/${tenor.id}`)
  const card = page.getByRole("link", { name: new RegExp(eventTitle) })
  await expect(card).toContainText("Meeting")
  await card.click()
  await expect(page).toHaveURL(new RegExp(`/events/${eventId}$`))
})

test("phone picker only offers the other participant and the sent mention opens their profile", async ({
  page,
  users
}) => {
  const alto = await users.create("Mentioning Alto")
  const tenor = await users.create("Mentioned Tenor")
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)
  await page.goto(`/members/${tenor.id}`)
  await page.getByRole("button", { name: "Message" }).click()
  const dialog = page.getByRole("dialog")
  const message = dialog.getByLabel("First message")
  await message.fill("@")
  const options = dialog.getByRole("listbox", { name: "Mention a member" }).getByRole("option")
  await expect(options).toHaveCount(1)
  await expect(options).toHaveText(tenor.name)
  await options.click()
  await message.pressSequentially("are you coming?")
  await expect(message).toHaveValue(`@${tenor.name} are you coming?`)
  await dialog.getByRole("button", { name: "Send message" }).click()
  const link = page.getByRole("link", { name: `@${tenor.name}` })
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/members/${tenor.id}$`))
})

test("a Message shows a live Event, and a link the reader can't open stays a link", async ({ page, users }) => {
  const alto = await users.create("Mentioning Alto")
  const tenor = await users.create("Mentioned Tenor")
  const eventTitle = `Autumn gathering ${crypto.randomUUID()}`
  const draftTitle = `Secret meeting ${crypto.randomUUID()}`
  const eventId = await publishedEvent(eventTitle, await groupOf(alto.id))
  const { rows } = await sql(
    `insert into post (title, body, author_id, audience_all, status)
     values ($1, '{"type":"doc","content":[]}', $2, true, 'Draft') returning id`,
    [draftTitle, tenor.id]
  )
  await signIn(page, alto)
  await page.goto(`/members/${tenor.id}`)
  await page.getByRole("button", { name: "Message" }).click()
  const { origin } = new URL(page.url())
  const hidden = `${origin}/news/${rows[0].id}`
  const missing = `${origin}/news/${crypto.randomUUID()}`
  const external = `https://outside.example/events/${eventId}`
  const dialog = page.getByRole("dialog")
  const message = dialog.getByLabel("First message")
  await message.fill(`See /events/${eventTitle}`)
  await expect(dialog.getByRole("option", { name: new RegExp(eventTitle) })).toBeVisible()
  await message.press("Enter")
  await expect(message).toHaveValue(`See ${eventTitle} `)
  const profile = `${origin}/members/${tenor.id}`
  await message.fill(`See ${origin}/events/${eventId} and ${hidden} and ${missing} and ${external} and ${profile}`)
  await dialog.getByRole("button", { name: "Send message" }).click()

  const timeline = page.locator("section[data-full-screen]")
  const card = timeline.getByRole("link", { name: new RegExp(eventTitle) })
  await expect(card).toContainText("Published")
  await expect(timeline.getByRole("link", { name: hidden })).toHaveText(hidden)
  await expect(timeline.getByRole("link", { name: missing })).toHaveText(missing)
  await expect(timeline).not.toContainText(draftTitle)
  await expect(timeline.getByRole("link", { name: external })).toHaveAttribute("target", "_blank")
  await expect(timeline.getByRole("link", { name: profile })).toHaveAttribute("href", `/members/${tenor.id}`)
  await expect(timeline.getByRole("link", { name: profile })).not.toHaveAttribute("target", "_blank")
  await sql("update event set status = 'Cancelled' where id = $1", [eventId])
  await page.reload()
  await expect(card).toContainText("Cancelled")

  await page.goto("/messages")
  await expect(page.getByText(`See ${eventTitle} and [Post] and [Post] and`, { exact: false })).toBeVisible()
})

test("an Event description links only readable published Posts and stores no title", async ({ page, users }) => {
  const writer = await users.create("Reference Writer")
  const other = await users.create("Reference Other")
  const groupId = await groupOf(writer.id)
  const otherGroupId = await groupOf(other.id)
  await sql(
    `insert into position_appointment (user_id, position_code, context_group_id, start_date)
     values ($1, 'gigledare', $2, '2020-01-01')`,
    [writer.id, groupId]
  )
  const name = `Reference post ${crypto.randomUUID()}`
  const { rows } = await sql(
    `insert into post (title, body, author_id, audience_all, status, published_at, first_published_at)
     values ($1, '{"type":"doc","content":[]}', $2, false, 'Published', now(), now()),
            ($3, '{"type":"doc","content":[]}', $4, true, 'Draft', null, null),
            ($5, '{"type":"doc","content":[]}', $4, false, 'Published', now(), now()) returning id`,
    [name, writer.id, `${name} draft`, other.id, `${name} hidden`]
  )
  await sql(`insert into post_target (post_id, group_id) values ($1,$2),($3,$4)`, [
    rows[0].id,
    groupId,
    rows[2].id,
    otherGroupId
  ])
  await signIn(page, writer)
  await page.goto(`/events/manage/new?organiser=${groupId}`)
  const description = page.getByRole("textbox", { name: "Description", exact: true })
  await description.click()
  await page.keyboard.type(`/posts/${name}`)
  const picker = page.getByRole("listbox", { name: "Link a post" })
  await expect(picker.getByRole("option")).toHaveCount(1)
  await expect(picker.getByRole("option")).toContainText(name)
  await page.keyboard.press("Enter")
  await expect(description.locator("[data-reference-title]")).toHaveAttribute("data-reference-title", name)
  const document = page.locator('input[type="hidden"][name="description"]')
  await expect(document).toHaveValue(new RegExp(`/news/${rows[0].id}`))
  await expect(document).not.toHaveValue(new RegExp(name))
})
