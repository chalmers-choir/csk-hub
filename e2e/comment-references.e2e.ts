import { randomUUID } from "node:crypto"
import { expect, type Page, type Locator } from "@playwright/test"
import { mentionToken } from "@csk-hub/shared/features/references"
import { holdBack, signIn, sql } from "./support"
import { test } from "./user-fixtures"

async function groupFor(...members: string[]) {
  const { rows } = await sql(`insert into "group" (name, type) values ($1, 'gig-group') returning id`, [
    `Discussion references ${randomUUID()}`
  ])
  const id = rows[0].id as string
  for (const member of members)
    await sql(
      `insert into direct_membership (user_id, group_id, start_date, voice) values ($1, $2, '2020-01-01', 'B2')`,
      [member, id]
    )
  return id
}

async function postFor(title: string, author: string, group: string) {
  const { rows } = await sql(
    `insert into post (title, body, author_id, audience_all, status, published_at, first_published_at)
      values ($1, '{"type":"doc","content":[]}', $2, false, 'Published', now(), now()) returning id`,
    [title, author]
  )
  const id = rows[0].id as string
  await sql("insert into post_target (post_id, group_id) values ($1, $2)", [id, group])
  return id
}

async function eventFor(title: string, group: string) {
  const { rows } = await sql(
    `insert into event (title, type, status, participation_mode, audience_all, starts_at, ends_at)
      values ($1, 'Meeting', 'Published', 'None', false, now() + interval '1 day', now() + interval '2 days')
      returning id`,
    [title]
  )
  const id = rows[0].id as string
  await sql("insert into event_target (event_id, group_id) values ($1, $2)", [id, group])
  return id
}

async function choose(page: Page, field: Locator, search: string, label: string) {
  await field.pressSequentially(search)
  await page.getByRole("option", { name: new RegExp(label) }).click()
}

async function discussionActions(page: Page, comment: Locator) {
  const trigger = comment.getByRole("button", { name: "Comment actions" })
  await trigger.focus()
  await trigger.press("Enter")
  return page.getByRole("dialog", { name: "Comment actions" })
}

test("Post and Event discussions use atomic mentions and permission-filtered internal links", async ({
  page,
  browser,
  users
}) => {
  test.setTimeout(120_000)
  const writer = await users.create("Discussion writer")
  const reader = await users.create("Discussion reader")
  const outside = await users.create("Discussion outside member")
  const shared = await groupFor(writer.id, reader.id)
  const privateGroup = await groupFor(writer.id)
  const suffix = randomUUID().slice(0, 8)
  const title = `Discussion ${suffix}`
  const hiddenTitle = `Private post ${suffix}`
  const eventTitle = `Meeting ${suffix}`
  const postId = await postFor(title, writer.id, shared)
  const hiddenId = await postFor(hiddenTitle, writer.id, privateGroup)
  const eventId = await eventFor(eventTitle, shared)
  const reading = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await signIn(page, writer)
    await page.goto(`/news/${postId}`)
    const origin = new URL(page.url()).origin
    const section = page.getByRole("region", { name: "Comments" })
    const composer = page.getByRole("form", { name: "Comment composer" })
    const field = composer.getByRole("textbox", { name: "Write a comment" })
    const chips = field.locator("[data-message-reference]")
    const releasePickerLabels = await holdBack(page, "/api/v1/references/resolve")
    try {
      await field.fill(`Hi @${outside.name}`)
      await expect(page.getByRole("option", { name: new RegExp(outside.username) })).toBeVisible()
      await expect(page.getByText("Only members who can read this will be notified.")).toHaveCount(0)
      await page.getByRole("option", { name: new RegExp(outside.username) }).click()
      await expect(chips).toHaveText(`@${outside.username}`)
      await field.press("End")
      await field.press("ArrowLeft")
      await field.press("Backspace")
      await expect(chips).toHaveCount(0)
      await field.fill(`Hi @${outside.username}`)
      await page.getByRole("option", { name: new RegExp(outside.username) }).click()
      await choose(page, field, `/events/${eventTitle}`, eventTitle)
      await expect(chips.last()).toHaveText(eventTitle)
      await field.press("End")
      await field.press("ArrowLeft")
      await field.press("Backspace")
      await expect(chips).toHaveCount(1)
      await field.press("End")
      await choose(page, field, `/events/${eventTitle}`, eventTitle)
      await choose(page, field, `/posts/${hiddenTitle}`, hiddenTitle)
      await expect(chips).toHaveCount(3)
      await expect(chips.last()).toHaveText(hiddenTitle)
    } finally {
      releasePickerLabels()
    }
    await composer.getByRole("button", { name: "Post comment" }).click()
    const comment = section.getByRole("article").filter({ hasText: writer.name })
    await expect(comment.getByRole("link", { name: eventTitle })).toBeVisible()
    await expect(comment.getByRole("link", { name: `@${outside.username}` })).toBeVisible()
    await expect(comment.getByRole("link", { name: hiddenTitle })).toBeVisible()
    await expect
      .poll(async () => (await sql("select text from comment where post_id=$1", [postId])).rows[0]?.text)
      .toContain(mentionToken(outside.id))
    const saved = (await sql("select text from comment where post_id=$1", [postId])).rows[0].text as string
    expect(saved).toContain(`${origin}/news/${hiddenId}`)
    expect(saved).toContain(`${origin}/events/${eventId}`)
    expect(saved).not.toContain(hiddenTitle)

    await (await discussionActions(page, comment)).getByRole("button", { name: "Edit", exact: true }).click()
    const edit = comment.getByRole("textbox", { name: "Edit comment" })
    await expect(edit.locator("[data-message-reference]")).toHaveCount(3)
    await edit.press("End")
    await edit.pressSequentially(" Updated")
    await comment.getByRole("button", { name: "Save" }).click()
    await expect(comment).toContainText("Updated")
    await expect
      .poll(async () => (await sql("select text from comment where post_id=$1", [postId])).rows[0]?.text)
      .toContain("Updated")

    const view = await reading.newPage()
    await signIn(view, reader)
    const releaseReadLabels = await holdBack(view, "/api/v1/references/resolve")
    try {
      await view.goto(`/news/${postId}`)
      const text = view.getByRole("region", { name: "Comments" }).getByRole("article").filter({ hasText: writer.name })
      await expect(text.locator("[data-message-references-loading]")).toBeVisible()
      await expect(text).not.toContainText(hiddenId)
      await expect(text).not.toContainText(outside.id)
      await expect(text).not.toContainText(hiddenTitle)
    } finally {
      releaseReadLabels()
    }
    const otherComment = view
      .getByRole("region", { name: "Comments" })
      .getByRole("article")
      .filter({ hasText: writer.name })
    await expect(otherComment.getByRole("link", { name: "[Post]", exact: true })).toHaveAttribute(
      "href",
      `/news/${hiddenId}`
    )
    await expect(otherComment).not.toContainText(hiddenTitle)
    await expect(otherComment.getByRole("link", { name: eventTitle })).toBeVisible()
    await expect(otherComment.getByRole("link", { name: `@${outside.username}` })).toHaveAttribute(
      "href",
      `/members/${outside.id}`
    )

    await (await discussionActions(view, otherComment)).getByRole("button", { name: "Reply", exact: true }).click()
    const reply = view.getByRole("textbox", { name: `Reply to ${writer.name}` })
    await reply.fill(`Thanks @${writer.username}`)
    await view.getByRole("option", { name: new RegExp(writer.username) }).click()
    await view.getByRole("button", { name: "Post reply" }).click()
    await expect(
      view.getByRole("region", { name: "Comments" }).getByRole("link", { name: `@${writer.username}` })
    ).toBeVisible()

    const postUrl = view.url()
    await otherComment.getByRole("link", { name: eventTitle }).click()
    await expect(view).toHaveURL(new RegExp(`/events/${eventId}$`))
    await view.getByRole("link", { name: "Discussion", exact: true }).click()
    const eventComposer = view.getByRole("form", { name: "Comment composer" })
    const eventField = eventComposer.getByRole("textbox", { name: "Write a comment" })
    await eventField.fill(`See /posts/${title}`)
    await view.getByRole("option", { name: new RegExp(title) }).click()
    await eventComposer.getByRole("button", { name: "Post comment" }).click()
    const linkedPost = view.getByRole("region", { name: "Comments" }).getByRole("link", { name: title })
    await expect(linkedPost).toBeVisible()
    await linkedPost.click()
    await expect(view).toHaveURL(postUrl)
    const breadcrumb = view.getByRole("navigation", { name: "Breadcrumb" })
    await breadcrumb.getByRole("link", { name: "Events" }).click()
    await expect(view).toHaveURL(new RegExp(`/events/${eventId}/discussion$`))
    await breadcrumb.getByRole("link", { name: "Event", exact: true }).click()
    await expect(view).toHaveURL(new RegExp(`/events/${eventId}$`))
    await breadcrumb.getByRole("link", { name: "News" }).click()
    await expect(view).toHaveURL(postUrl)
  } finally {
    await reading.close()
    await sql("delete from event where id=$1", [eventId])
    await sql("delete from post where id in ($1,$2)", [postId, hiddenId])
    await sql("delete from direct_membership where group_id in ($1,$2)", [shared, privateGroup])
    await sql('delete from "group" where id in ($1,$2)', [shared, privateGroup])
  }
})

test("discussion pickers exclude their own parent and stored self-links are plain titles", async ({ page, users }) => {
  test.setTimeout(90_000)
  const writer = await users.create("Self-link writer")
  const group = await groupFor(writer.id)
  const suffix = randomUUID().slice(0, 8)
  const postTitle = `Self reference ${suffix} post`
  const eventTitle = `Self reference ${suffix} event`
  const postId = await postFor(postTitle, writer.id, group)
  const otherPost = await postFor(`${postTitle} other`, writer.id, group)
  const eventId = await eventFor(eventTitle, group)
  const otherEvent = await eventFor(`${eventTitle} other`, group)
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await signIn(page, writer)
    for (const { kind, route, id, title } of [
      { kind: "posts", route: "news", id: postId, title: postTitle },
      { kind: "events", route: "events", id: eventId, title: eventTitle }
    ]) {
      await page.goto(`/${route}/${id}`)
      if (kind === "events") await page.getByRole("link", { name: "Discussion", exact: true }).click()
      const section = page.getByRole("region", { name: "Comments" })
      const composer = page.getByRole("form", { name: "Comment composer" })
      const field = composer.getByRole("textbox", { name: "Write a comment" })
      const parent = page.getByRole("option").filter({ has: page.getByText(title, { exact: true }) })
      const other = page.getByRole("option", { name: new RegExp(`${title} other`) })
      async function checkPicker(editor: Locator) {
        await editor.fill(`/${kind}/${title}`)
        await expect(other).toBeVisible()
        await expect(parent).toHaveCount(0)
      }
      await checkPicker(field)
      await field.fill(`Self link: /${route}/${id}`)
      await composer.getByRole("button", { name: "Post comment" }).click()
      const comment = section.getByRole("article").filter({ hasText: "Self link:" })
      await expect(comment).toContainText(title)
      await expect(comment.getByRole("link", { name: title, exact: true })).toHaveCount(0)

      await (await discussionActions(page, comment)).getByRole("button", { name: "Edit", exact: true }).click()
      // The draft replaces the text that identifies the comment, so find the editor by its section.
      const edit = section.getByRole("textbox", { name: "Edit comment" })
      await checkPicker(edit)
      await edit.fill("")
      await section.getByRole("button", { name: "Cancel", exact: true }).click()

      await (await discussionActions(page, comment)).getByRole("button", { name: "Reply", exact: true }).click()
      const reply = composer.getByRole("textbox", { name: `Reply to ${writer.name}` })
      await checkPicker(reply)
      await reply.fill(`Reply self link: /${route}/${id}`)
      await composer.getByRole("button", { name: "Post reply" }).click()
      const replyRow = section.getByRole("article").filter({ hasText: "Reply self link:" })
      await expect(replyRow).toContainText(title)
      await expect(replyRow.getByRole("link", { name: title, exact: true })).toHaveCount(0)
    }
  } finally {
    await sql("delete from event where id in ($1,$2)", [eventId, otherEvent])
    await sql("delete from post where id in ($1,$2)", [postId, otherPost])
    await sql("delete from direct_membership where group_id=$1", [group])
    await sql('delete from "group" where id=$1', [group])
  }
})
