import { expect, type Page } from "@playwright/test"
import { holdBack, signIn, sql } from "./support"
import { test } from "./user-fixtures"

async function trackPageMoves(page: Page) {
  await page.evaluate(() => {
    const moves: string[] = []
    document.addEventListener("animationstart", (event) => {
      if (event.animationName !== "pending-page-arrive" || !(event.target instanceof Element)) return
      const type = event.target.closest("[data-page-skeleton-arrival]")?.getAttribute("data-page-skeleton-arrival")
      if (type) moves.push(type)
    })
    const start = document.startViewTransition.bind(document)
    document.startViewTransition = (options) => {
      if (typeof options === "object") moves.push(...(options?.types ?? ["untyped"]))
      else moves.push("untyped")
      return start(options)
    }
    Object.assign(window, { referenceMoves: moves })
  })
  return () => page.evaluate(() => (window as Window & { referenceMoves?: string[] }).referenceMoves)
}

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
  const tenor = await users.create(`Mentioned Tenor ${crypto.randomUUID().slice(0, 8)}`)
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
  await expect(body.locator("[data-mention]")).toHaveAttribute("data-mention", tenor.username)
  await body.press("ArrowLeft")
  await body.press("Backspace")
  await expect(body.locator("[data-mention]")).toHaveCount(0)
  await body.press("End")
  await page.keyboard.type(`@${tenor.username}`)
  await expect(page.getByRole("option", { name: new RegExp(tenor.username) })).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(body.locator("[data-mention]")).toHaveAttribute("data-mention", tenor.username)
  await page.keyboard.type("has the details.")
  await page.keyboard.press("Enter")
  await page.keyboard.type(`/events/${eventTitle}`)
  await expect(page.getByRole("option", { name: new RegExp(eventTitle) })).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(body.locator("[data-reference-title]")).toHaveAttribute("data-reference-title", eventTitle)
  await expect(body.locator("[data-editor-reference]").last()).toHaveAttribute("contenteditable", "false")
  await body.press("ArrowLeft")
  await body.press("Backspace")
  await expect(body.locator("[data-reference-title]")).toHaveCount(0)
  await body.press("End")
  await page.keyboard.type(`/events/${eventTitle}`)
  await page.getByRole("option", { name: new RegExp(eventTitle) }).click()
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
  const releaseFeedLabels = await holdBack(page, "/api/v1/references/resolve")
  await page.goto("/news")
  const feedCard = page.getByRole("link", { name: new RegExp(title) })
  try {
    await expect(feedCard.locator("[data-post-preview-loading]")).toBeVisible()
    await expect(feedCard).not.toContainText("has the details.")
    await expect(feedCard).not.toContainText(eventId)
  } finally {
    releaseFeedLabels()
  }
  await expect(feedCard).toContainText(`@${tenor.username} has the details.`)
  await expect(feedCard).toContainText(eventTitle)
  await expect(feedCard).not.toContainText(eventId)
  await feedCard.click()
  await expect(page.getByRole("link", { name: `@${tenor.username}` })).toHaveAttribute("href", `/members/${tenor.id}`)
  const card = page.getByRole("link", { name: new RegExp(eventTitle) })
  await expect(card).toContainText("Meeting")
  const postUrl = page.url()
  const moves = await trackPageMoves(page)
  await card.click()
  await expect(page).toHaveURL(new RegExp(`/events/${eventId}$`))
  await expect.poll(moves).toEqual(["reference"])
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "News" }).click()
  await expect(page).toHaveURL(postUrl)
  await expect.poll(moves).toEqual(["reference", "reference-back"])

  // A native back from exactly the same page must not repeat the app's own animation.
  await card.click()
  await expect(page).toHaveURL(new RegExp(`/events/${eventId}$`))
  await expect.poll(moves).toEqual(["reference", "reference-back", "reference"])
  await page.goBack()
  await expect(page).toHaveURL(postUrl)
  expect(await moves()).toEqual(["reference", "reference-back", "reference"])

  const releaseBodyLabels = await holdBack(page, "/api/v1/references/resolve")
  try {
    await page.goto(postUrl)
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible()
    await expect(page.locator("[data-document-references-loading]")).toBeVisible()
    await expect(page.getByText("has the details.", { exact: false })).toHaveCount(0)
  } finally {
    releaseBodyLabels()
  }
  await expect(page.getByRole("link", { name: `@${tenor.username}` })).toBeVisible()

  const eventDescription = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text: postUrl, marks: [{ type: "link", attrs: { href: postUrl } }] }]
      }
    ]
  }
  await sql("update event set description = $1::jsonb where id = $2", [JSON.stringify(eventDescription), eventId])
  const releaseEventLabels = await holdBack(page, "/api/v1/references/resolve")
  try {
    await page.goto(`/events/${eventId}`)
    await expect(page.getByRole("heading", { name: eventTitle, level: 1 })).toBeVisible()
    await expect(page.locator("[data-document-references-loading]")).toBeVisible()
  } finally {
    releaseEventLabels()
  }
  await expect(page.getByRole("link", { name: new RegExp(title) })).toBeVisible()
})

test("phone picker searches all members and an outside mention opens their profile", async ({ page, users }) => {
  const alto = await users.create("Mentioning Alto")
  const tenor = await users.create("Mentioned Tenor")
  const outside = await users.create("Mentioned Outside")
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)
  await page.goto(`/members/${tenor.id}`)
  await page.getByRole("button", { name: "Message" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("button", { name: "Start conversation" }).click()
  const message = page.getByLabel("Message", { exact: true })
  await message.fill(`@${outside.username}`)
  await page.getByRole("option", { name: new RegExp(outside.username) }).click()
  await message.pressSequentially("are you coming?")
  await expect(message).toHaveText(`@${outside.username} are you coming?`)
  const sent = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/api\/v1\/conversations\/[^/]+\/messages$/.test(new URL(response.url()).pathname)
  )
  await page.getByRole("button", { name: "Send message" }).click()
  expect((await sent).ok()).toBe(true)
  const link = page.getByRole("link", { name: `@${outside.username}` })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute("href", `/members/${outside.id}`)

  const input = page.getByRole("textbox", { name: "Message", exact: true })
  await input.fill(`Hi @${tenor.name}`)
  await page.getByRole("option", { name: new RegExp(tenor.username) }).click()
  await expect(input.locator("[data-message-reference]")).toHaveText(`@${tenor.username}`)
  await input.press("End")
  await input.press("ArrowLeft")
  await input.press("Backspace")
  await expect(input.locator("[data-message-reference]")).toHaveCount(0)
  await expect(input).toHaveText("Hi")
  await input.fill(`Hi @${tenor.username}`)
  await page.getByRole("option", { name: new RegExp(tenor.username) }).click()
  await input.press("Home")
  await input.press("ArrowRight")
  await input.press("ArrowRight")
  await input.press("ArrowRight")
  await input.press("Delete")
  await expect(input.locator("[data-message-reference]")).toHaveCount(0)
  await input.fill("Original text")
  await input.press("Home")
  await input.press("Shift+End")
  await input.evaluate((element) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData("text/plain", "Plain first\nPlain second")
    clipboardData.setData("text/html", "<b>Must not paste formatting</b>")
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect(input.locator("p")).toHaveCount(2)
  await expect(input.locator("p").first()).toHaveText("Plain first")
  await expect(input.locator("p").last()).toHaveText("Plain second")
  await expect(input.locator("b")).toHaveCount(0)
  const conversationUrl = page.url()
  const moves = await trackPageMoves(page)
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/members/${outside.id}$`))
  await expect.poll(moves).toEqual(["reference"])
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Messages" }).click()
  await expect(page).toHaveURL(conversationUrl)
  await expect.poll(moves).toEqual(["reference", "reference-back"])

  // Reload the inbox with a cold reference cache. The row can appear, but not its partially resolved preview.
  const release = await holdBack(page, "/api/v1/references/resolve")
  try {
    await page.goto("/messages")
    const row = page.locator(`main a[href="${new URL(conversationUrl).pathname}"]`)
    await expect(row).toBeVisible()
    await expect(row.locator("[data-inbox-preview-loading]")).toBeVisible()
    await expect(row).not.toContainText("are you coming?")
    await expect(row).not.toContainText(outside.id)
  } finally {
    release()
  }
  const row = page.locator(`main a[href="${new URL(conversationUrl).pathname}"]`)
  await expect(row).toContainText(`@${outside.username} are you coming?`)
  await expect(row.locator("[data-inbox-preview-loading]")).toHaveCount(0)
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
  await dialog.getByRole("button", { name: "Start conversation" }).click()
  const message = page.getByLabel("Message", { exact: true })
  await message.fill(`See /events/${eventTitle}`)
  await expect(page.getByRole("option", { name: new RegExp(eventTitle) })).toBeVisible()
  await message.press("Enter")
  await expect(message.locator("[data-message-reference]")).toContainText(eventTitle.slice(0, 20))
  const profile = `${origin}/members/${tenor.id}`
  await message.fill(`See ${origin}/events/${eventId} and ${hidden} and ${missing} and ${external} and ${profile}`)
  const sent = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/api\/v1\/conversations\/[^/]+\/messages$/.test(new URL(response.url()).pathname)
  )
  await page.getByRole("button", { name: "Send message" }).click()
  expect((await sent).ok()).toBe(true)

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
  const releaseTimelineLabels = await holdBack(page, "/api/v1/references/resolve")
  await page.reload()
  try {
    await expect(timeline.locator("[data-message-references-loading]")).toBeVisible()
    await expect(timeline).not.toContainText(eventTitle)
    await expect(timeline).not.toContainText(hidden)
    await expect(timeline).not.toContainText("See ")
  } finally {
    releaseTimelineLabels()
  }
  await expect(card).toContainText("Cancelled")
  await expect(timeline.locator("[data-message-references-loading]")).toHaveCount(0)
  const conversationUrl = page.url()
  const moves = await trackPageMoves(page)
  await card.click()
  await expect(page).toHaveURL(new RegExp(`/events/${eventId}$`))
  await expect.poll(moves).toEqual(["reference"])
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Messages" }).click()
  await expect(page).toHaveURL(conversationUrl)
  await expect.poll(moves).toEqual(["reference", "reference-back"])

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
