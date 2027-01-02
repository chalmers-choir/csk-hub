import { randomUUID } from "node:crypto"
import { expect, type Locator } from "@playwright/test"
import {
  countAnswers,
  discussionOn,
  failWrites,
  holdWrites,
  type Parent,
  publishPost,
  storeComment
} from "./discussion-support"
import { E2E_ORIGIN } from "./fixtures"
import { fixtures, holdBack, signIn, sql } from "./support"
import { test as base } from "./user-fixtures"

const phone = { width: 375, height: 800 }
const { author } = fixtures

/** A Post by `author`, long enough to scroll on a phone. */
const test = base.extend<{ post: Parent }>({
  post: async ({ baseURL: _ }, use) => {
    const paragraphs = Array.from({ length: 25 }, (_, index) => `Paragraph ${index + 1}`)
    const id = await publishPost(author.id, { paragraphs })
    try {
      await use({ kind: "posts", id })
    } finally {
      await sql("delete from post where id = $1", [id])
    }
  }
})

test("on a phone the composer stays at the bottom edge while loading, scrolling and typing", async ({ page, post }) => {
  async function expectAtBottom(element: Locator, height: number) {
    const gap = async () => {
      const box = await element.boundingBox()
      return box ? Math.abs(height - box.y - box.height) : height
    }
    await expect.poll(gap).toBeLessThan(6)
  }
  await page.setViewportSize(phone)
  await signIn(page, author)
  const releaseComments = await holdBack(page, `/api/v1/discussions/posts/${post.id}/comments`)
  await page.goto(`/news/${post.id}`)
  const { section, composer, input } = discussionOn(page)
  const empty = section.getByText("No comments yet")
  try {
    await expect(section.getByRole("status", { name: "Loading comments…" })).toBeVisible()
    await expect(empty).toHaveCount(0)
    await expectAtBottom(composer, phone.height)
  } finally {
    releaseComments()
  }
  await expect(page.getByRole("navigation", { name: "Quick access" })).toHaveCount(0)

  await empty.scrollIntoViewIfNeeded()
  await expect(empty).toBeInViewport()
  await expect(page.getByText("Paragraph 1", { exact: true })).not.toBeInViewport()
  await expectAtBottom(composer, phone.height)

  // A shorter window stands in for the software keyboard.
  await input.focus()
  await page.setViewportSize({ ...phone, height: 500 })
  await expectAtBottom(composer, 500)
})

test("reactions on a Post show at once, and one that fails is taken back alone", async ({ page, post }) => {
  await signIn(page, author)
  await page.goto(`/news/${post.id}`)
  const { section, reactToPost } = discussionOn(page)
  const mine = (emoji: string) => section.getByRole("button", { name: `${emoji} 1`, pressed: true })
  const answers = countAnswers(page, "PUT", post)

  await failWrites(page, "PUT", post, { once: true })
  const release = await holdWrites(page, "PUT", post)
  await reactToPost("🌭")
  await reactToPost("📗")
  await expect(mine("🌭")).toBeVisible()
  await expect(mine("📗")).toBeVisible()
  release()
  await expect(mine("🌭")).toHaveCount(0)
  await expect(mine("📗")).toBeVisible()

  await mine("📗").click()
  await expect(mine("📗")).toHaveCount(0)
  await reactToPost("📗")
  await expect(mine("📗")).toBeVisible()
  await expect.poll(answers).toBe(4)
  await page.reload()
  await expect(mine("📗")).toBeVisible()
  await expect(mine("🌭")).toHaveCount(0)
})

test("a quick change of mind about a comment keeps only the last reaction", async ({ page, post }) => {
  await storeComment(post.id, author.id, "What do you think?")
  await signIn(page, author)
  await page.goto(`/news/${post.id}`)
  const { comment, openActions } = discussionOn(page)
  const shown = comment("What do you think?")
  const mine = (emoji: string) => shown.getByRole("button", { name: `${emoji} 1`, pressed: true })
  const answers = countAnswers(page, "PUT", post)
  const release = await holdWrites(page, "PUT", post)
  try {
    for (const emoji of ["🍕", "❤️"]) {
      await (await openActions(shown)).getByRole("button", { name: emoji, exact: true }).click()
      await expect(mine(emoji)).toBeVisible()
    }
    await expect(mine("🍕")).toHaveCount(0)
  } finally {
    release()
  }
  await expect.poll(answers).toBe(2)
  await page.reload()
  await expect(mine("❤️")).toBeVisible()
  await expect(mine("🍕")).toHaveCount(0)
})

test(
  "on a phone a comment is posted, edited and deleted without waiting for the API",
  { tag: "@smoke" },
  async ({ page, post }) => {
    await page.setViewportSize(phone)
    await signIn(page, author)
    await page.goto(`/news/${post.id}`)
    const { section, input, comment, actionsOf, send, expectSaved, act } = discussionOn(page)

    const releasePost = await holdWrites(page, "POST", post)
    await send("Coming along")
    await expect(comment("Coming along")).toContainText("Posting…")
    await expect(comment("Coming along")).toContainText("Just now")
    await expect(input).toHaveText("")
    releasePost()
    await expectSaved("Coming along")

    const releaseEdit = await holdWrites(page, "PATCH", post)
    await act(comment("Coming along"), "Edit")
    await section.getByRole("textbox", { name: "Edit comment" }).fill("Bringing a friend")
    await section.getByRole("button", { name: "Save" }).click()
    await expect(comment("Bringing a friend")).toContainText("Saving…")
    await expect(actionsOf(comment("Bringing a friend"))).toBeDisabled()
    releaseEdit()
    await expectSaved("Bringing a friend")
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone.width)

    const deleted = countAnswers(page, "DELETE", post)
    const releaseDelete = await holdWrites(page, "DELETE", post)
    await act(comment("Bringing a friend"), "Delete")
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
    await expect(comment("Bringing a friend")).toHaveCount(0)
    expect(deleted()).toBe(0)
    releaseDelete()
    await expect.poll(deleted).toBe(1)
    await page.reload()
    await expect(section.getByText("No comments yet")).toBeVisible()
  }
)

test("holding any part of a comment opens its actions, without intercepting scrolls or controls", async ({
  page,
  post
}) => {
  await storeComment(post.id, author.id, "Hold this one https://example.com/")
  await page.setViewportSize(phone)
  await signIn(page, author)
  await page.goto(`/news/${post.id}`)
  const { comment } = discussionOn(page)
  const row = comment("Hold this one")
  const holdArea = row.locator("[data-comment-hold]")
  const menu = page.getByRole("dialog", { name: "Comment actions" })
  await row.scrollIntoViewIfNeeded()
  await expect(row).toBeVisible()
  const touch = (type: "touchstart" | "touchmove" | "touchend", dy = 0, control = false) =>
    row.evaluate(
      (target, { type, dy, control }) => {
        const header = target.querySelector("header")
        if (!header) throw new Error("Comment header not found")
        const bounds = header.getBoundingClientRect()
        // A real hit test in the blank space to the right of the author, not the comment's text.
        const x = Math.min(bounds.right - 3, innerWidth - 30)
        const y = bounds.top + bounds.height / 2
        const hit = control ? target.querySelector("a") : document.elementFromPoint(x, y)
        if (!hit || !target.contains(hit)) throw new Error("Comment hit area is not visible")
        const point = new Touch({ identifier: 1, target: hit, clientX: x, clientY: y + dy })
        return hit.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches: type === "touchend" ? [] : [point]
          })
        )
      },
      { type, dy, control }
    )

  await touch("touchstart")
  expect(await touch("touchmove", 45)).toBe(true)
  // Longer than a hold takes, since nothing on screen tells that the hold was given up.
  await page.waitForTimeout(600)
  await expect(menu).toHaveCount(0)
  await touch("touchend")

  await expect(row.getByRole("link")).toHaveAttribute("href", "https://example.com/")
  await touch("touchstart", 0, true)
  await page.waitForTimeout(600)
  await expect(menu).toHaveCount(0)
  await touch("touchend", 0, true)

  await touch("touchstart")
  await expect(menu.getByRole("button", { name: "Edit", exact: true })).toBeVisible()
  await expect(holdArea).toHaveClass(/bg-muted\/50/)
  expect(await touch("touchend")).toBe(false)
  await expect(menu).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)
  await expect(holdArea).not.toHaveClass(/bg-muted\/50/)
})

test("a personal Post owner cannot moderate another member's root or reply, including the hold menu", async ({
  page,
  post
}) => {
  // Earlier readers may have lost access after an audience change; their contributions remain.
  const root = await storeComment(post.id, fixtures.listener.id, "Earlier reader’s question")
  await storeComment(post.id, fixtures.listener.id, "Earlier reader’s reply", root)
  await storeComment(post.id, author.id, "My own reply", root)
  await page.setViewportSize(phone)
  await signIn(page, author)
  await page.goto(`/news/${post.id}`)
  const { section, comment, openActions } = discussionOn(page)
  const text = page.getByText("Earlier reader’s question", { exact: true })
  await expect(text).toBeVisible()
  const touch = (type: "touchstart" | "touchend") =>
    text.evaluate((target, type) => {
      const point = new Touch({ identifier: 1, target, clientX: 180, clientY: 100 })
      target.dispatchEvent(
        new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [point] })
      )
    }, type)
  await touch("touchstart")
  const menu = page.getByRole("dialog", { name: "Comment actions" })
  await expect(menu.getByRole("button", { name: "Reply", exact: true })).toBeVisible()
  await touch("touchend")
  await expect(menu.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0)
  await expect(menu.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)
  await section.getByRole("button", { name: "Show 2 replies" }).click()
  const otherActions = await openActions(comment("Earlier reader’s reply"))
  await expect(otherActions.getByRole("button", { name: "Reply", exact: true })).toBeVisible()
  await expect(otherActions.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0)
  await expect(otherActions.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)
  const ownActions = await openActions(comment("My own reply"))
  await expect(ownActions.getByRole("button", { name: "Edit", exact: true })).toBeVisible()
  await expect(ownActions.getByRole("button", { name: "Delete", exact: true })).toBeVisible()
})

test("a comment shows its author's own picture while it is being saved", async ({ page, users }) => {
  const writer = await users.create("Pictured writer")
  const picture = `/api/v1/members/${writer.id}/avatar/${randomUUID()}`
  await sql('update "user" set image = $1 where id = $2', [`${E2E_ORIGIN}${picture}`, writer.id])
  await page.route(
    (url) => url.pathname === picture,
    (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64"/></svg>'
      })
  )
  const post: Parent = { kind: "posts", id: await publishPost(writer.id) }
  try {
    await signIn(page, writer)
    await page.goto(`/news/${post.id}`)
    const { comment, send, expectSaved } = discussionOn(page)
    const shown = comment("Look at me").locator("img")
    const release = await holdWrites(page, "POST", post)
    await send("Look at me")
    await expect(shown).toHaveAttribute("src", new RegExp(picture))
    release()
    await expectSaved("Look at me")
    await expect(shown).toHaveAttribute("src", new RegExp(picture))
  } finally {
    await sql("delete from post where id = $1", [post.id])
  }
})

test("a comment that couldn't be sent can be restored to the composer or sent again", async ({ page, post }) => {
  await signIn(page, author)
  await page.goto(`/news/${post.id}`)
  const { input, comment, send, expectSaved } = discussionOn(page)
  const stopFailing = await failWrites(page, "POST", post)

  await send("Restore this one")
  await expect(comment("Restore this one")).toContainText("Could not post")
  await comment("Restore this one").getByRole("button", { name: "Restore text" }).click()
  await expect(input).toHaveText("Restore this one")
  await expect(comment("Restore this one")).toHaveCount(0)

  await send("Retry this one")
  await expect(comment("Retry this one")).toContainText("Could not post")
  stopFailing()
  await comment("Retry this one").getByRole("button", { name: "Retry", exact: true }).click()
  await expectSaved("Retry this one")
  await page.reload()
  await expectSaved("Retry this one")
  await expect(comment("Restore this one")).toHaveCount(0)
})

test("a comment that was saved shows once, even when its answer is lost", async ({ page, post }) => {
  await signIn(page, author)
  await page.goto(`/news/${post.id}`)
  const { send, expectSaved } = discussionOn(page)
  await failWrites(page, "POST", post, { afterSaving: true })
  await send("Saved all the same")
  await expectSaved("Saved all the same")
  await page.reload()
  await expectSaved("Saved all the same")
})

test("a member writes the next comment while the first is still being sent", async ({ page, post }) => {
  await signIn(page, author)
  await page.goto(`/news/${post.id}`)
  const { section, comment, send, expectSaved } = discussionOn(page)
  const release = await holdWrites(page, "POST", post)
  await send("First")
  await send("Second")
  await expect(comment("Posting…")).toHaveCount(2)
  release()
  await expectSaved("First")
  await expectSaved("Second")
  await page.reload()
  await expect(section.getByRole("article")).toContainText(["First", "Second"])
})

test("a long thread shows its newest ten replies, and ten earlier ones on request", async ({ page, post }) => {
  const root = await storeComment(post.id, author.id, "A long thread")
  await sql(
    `insert into comment (post_id, parent_comment_id, author_id, text, created_at)
     select $1, $2, $3, 'Reply ' || n, now() - interval '1 day' + n * interval '1 second' from generate_series(1, 103) n`,
    [post.id, root, author.id]
  )
  await signIn(page, author)
  await page.goto(`/news/${post.id}`)
  const { section, comment, send, expectSaved, act } = discussionOn(page)
  const reply = (text: string) => section.getByText(text, { exact: true })
  await section.getByRole("button", { name: "Show 103 replies" }).click()
  await expect(reply("Reply 94")).toBeVisible()
  await expect(reply("Reply 93")).toHaveCount(0)

  await act(comment("A long thread"), "Reply")
  await send("Newest reply")
  await expectSaved("Newest reply")
  await expect(reply("Reply 93")).toHaveCount(0)

  await section.getByRole("button", { name: "Show earlier replies" }).click()
  await expect(reply("Reply 85")).toBeVisible()
  await expect(reply("Reply 83")).toHaveCount(0)
  await expect(reply("Newest reply")).toHaveCount(1)
})

test("editing locks the rest of the discussion, and a deleted comment leaves its replies", async ({ page, post }) => {
  const root = await storeComment(post.id, author.id, "Shall we share a car?")
  await storeComment(post.id, author.id, "Plenty of space", root)
  await signIn(page, author)
  await page.goto(`/news/${post.id}`)
  const { section, input, comment, actionsOf, act } = discussionOn(page)
  const question = comment("Shall we share a car?")
  await section.getByRole("button", { name: "Show 1 reply" }).click()
  await expect(actionsOf(comment("Plenty of space"))).toBeEnabled()

  await act(question, "Edit")
  await expect(input).toBeDisabled()
  await expect(section.getByRole("button", { name: "React", exact: true })).toBeDisabled()
  await expect(actionsOf(comment("Plenty of space"))).toBeDisabled()
  await section.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(input).toBeEnabled()

  await act(question, "Delete")
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
  await expect(section.getByText("Comment deleted")).toBeVisible()
  await expect(question).toHaveCount(0)
  await expect(comment("Plenty of space")).toBeVisible()
})

test("members discuss an Event beside the private message in their Response", async ({ page, browser }) => {
  const { alto, tenor } = fixtures
  const choir = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [randomUUID()])
  const choirId = choir.rows[0].id
  await sql(`insert into choir (group_id) values ($1)`, [choirId])
  await sql(
    `insert into choir_placement (user_id, choir_id, start_date) values ($1, $3, '2020-01-01'), ($2, $3, '2020-01-01')`,
    [alto.id, tenor.id, choirId]
  )
  const event = await sql(
    `insert into event (title, type, status, participation_mode, audience_all, starts_at, ends_at)
     values ($1, 'Meeting', 'Published', 'ResponseRequired', false, now() + interval '7 days', now() + interval '7 days 2 hours')
     returning id`,
    [randomUUID()]
  )
  const eventId = event.rows[0].id
  await sql(`insert into event_target (event_id, group_id) values ($1, $2)`, [eventId, choirId])
  const reading = await browser.newContext()
  try {
    await signIn(page, tenor)
    await page.goto(`/events/${eventId}`)
    const asker = discussionOn(page)
    await page.getByRole("button", { name: "Yes", exact: true }).click()
    await expect(page.getByRole("button", { name: "Message the organiser" })).toBeVisible()
    await expect(asker.section).toHaveCount(0)
    await page.getByRole("link", { name: "Discussion", exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/events/${eventId}/discussion$`))
    await expect(page.getByRole("button", { name: "Message the organiser" })).toHaveCount(0)
    await asker.send("Shall we share a car?")
    await asker.expectSaved("Shall we share a car?")

    const reader = await reading.newPage()
    await signIn(reader, alto)
    await reader.goto(`/events/${eventId}/discussion`)
    const answerer = discussionOn(reader)
    const question = answerer.comment("Shall we share a car?")
    const actions = await answerer.openActions(question)
    await expect(actions.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0)
    await expect(actions.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0)
    await actions.getByRole("button", { name: "Reply", exact: true }).click()
    await expect(reader.getByRole("textbox", { name: `Reply to ${tenor.name}` })).toBeVisible()
    await answerer.send("Yes, plenty of space")
    await answerer.expectSaved("Yes, plenty of space")
    await answerer.act(answerer.comment("Yes, plenty of space"), "Reply")
    await answerer.send("Let's meet at the entrance")
    await answerer.expectSaved("Let's meet at the entrance")

    await page.reload()
    await asker.section.getByRole("button", { name: "Show 2 replies" }).click()
    await expect(asker.comment("Yes, plenty of space")).toBeVisible()
    await expect(asker.comment("Let's meet at the entrance")).toBeVisible()
  } finally {
    await reading.close()
    await sql("delete from event where id = $1", [eventId])
    await sql("delete from choir_placement where choir_id = $1", [choirId])
    await sql("delete from choir where group_id = $1", [choirId])
    await sql(`delete from "group" where id = $1`, [choirId])
  }
})
