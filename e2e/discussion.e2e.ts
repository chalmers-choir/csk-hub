import { randomUUID } from "node:crypto"
import { expect, test, type Locator, type Page } from "@playwright/test"
import { fixtures, holdBack, signIn, sql } from "./support"
import { E2E_ORIGIN } from "./fixtures"

async function commentActions(page: Page, comment: Locator) {
  await comment.locator("[data-comment-hold]").click({ button: "right" })
  return page.getByRole("dialog", { name: "Comment actions" })
}

test("on a phone, react, edit and delete a comment before recall hides the discussion", async ({ page }) => {
  const { author } = fixtures
  const body = {
    type: "doc",
    content: Array.from({ length: 25 }, (_, index) => ({
      type: "paragraph",
      content: [{ type: "text", text: `Hello! ${index}` }]
    }))
  }
  const { rows } = await sql(
    `insert into post(title,body,author_id,audience_all,status,published_at,first_published_at)
 values ($1,$2::jsonb,$3,false,'Published',now(),now()) returning id`,
    [randomUUID(), JSON.stringify(body), author.id]
  )
  const id = rows[0].id
  const avatarPath = `/api/v1/members/${author.id}/avatar/${randomUUID()}`
  const originalAvatar = (await sql('select image from "user" where id=$1', [author.id])).rows[0]?.image
  await sql('update "user" set image=$1 where id=$2', [`${E2E_ORIGIN}${avatarPath}`, author.id])
  await page.route(
    (url) => url.pathname === avatarPath,
    (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        headers: { "cache-control": "private, max-age=86400" },
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="purple"/></svg>'
      })
  )
  try {
    await page.setViewportSize({ width: 375, height: 800 })
    await signIn(page, author)
    const ownAvatar = page.getByRole("button", { name: "My account", exact: true }).locator("img")
    await expect(ownAvatar).toHaveAttribute("src", `${E2E_ORIGIN}${avatarPath}?size=small`)
    const releaseComments = await holdBack(page, `/api/v1/discussions/posts/${id}/comments`)
    await page.goto(`/news/${id}`)
    const section = page.getByRole("region", { name: "Comments" })
    const fixedComposer = page.getByRole("form", { name: "Comment composer" })
    try {
      await expect(fixedComposer).toBeInViewport()
      await expect(section.getByRole("status", { name: "Loading comments…" })).toBeVisible()
      await expect(section.getByText("No comments yet")).toHaveCount(0)
    } finally {
      releaseComments()
    }
    await expect(section.getByText("No comments yet")).toBeVisible()
    const bounds = await fixedComposer.boundingBox()
    expect(bounds?.y ?? 0).toBeGreaterThan(500)
    expect((bounds?.y ?? 0) + (bounds?.height ?? 0)).toBeLessThanOrEqual(800)
    await expect(page.getByRole("navigation", { name: "Quick access" })).toHaveCount(0)
    await expect(page.locator("[data-navigation]")).toBeHidden()
    await expect
      .poll(async () => {
        const current = await fixedComposer.boundingBox()
        return current ? Math.abs(800 - (current.y + current.height)) : 800
      })
      .toBeLessThan(6)
    const scrollPane = page.locator('[data-scroll-restoration-id="page"]')
    await expect(page.locator("[data-detail-footer]").getByRole("form", { name: "Comment composer" })).toBeVisible()
    await expect(scrollPane.getByRole("form", { name: "Comment composer" })).toHaveCount(0)
    await scrollPane.evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
    await expect.poll(() => scrollPane.evaluate((element) => element.scrollTop)).toBeGreaterThan(50)
    await expect.poll(async () => (await fixedComposer.boundingBox())?.y).toBe(bounds?.y)
    await scrollPane.evaluate((element) => {
      element.scrollTop = 0
    })
    await expect.poll(async () => (await fixedComposer.boundingBox())?.y).toBe(bounds?.y)
    // A smaller visual viewport approximates opening the mobile software keyboard. The
    // pinned bar remains at the visible edge, and the page itself keeps its independent scroll.
    await fixedComposer.getByRole("textbox").focus()
    await page.setViewportSize({ width: 375, height: 500 })
    await expect
      .poll(async () => {
        const b = await fixedComposer.boundingBox()
        return b ? Math.abs(500 - b.y - b.height) : 500
      })
      .toBeLessThan(6)
    await fixedComposer.getByRole("textbox").blur()
    await page.setViewportSize({ width: 375, height: 800 })
    await expect.poll(async () => (await fixedComposer.boundingBox())?.y).toBe(bounds?.y)
    const react = section.getByRole("button", { name: "React", exact: true })
    const slowReaction = Promise.withResolvers<void>()
    await page.route(
      "**/api/v1/discussions/posts/**/reactions",
      async (route) => {
        await slowReaction.promise
        await route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
      },
      { times: 1 }
    )
    try {
      await react.click()
      await page.getByRole("button", { name: "🌭", exact: true }).click()
      const heldEmoji = section.getByRole("button", { name: "🌭 1", pressed: true })
      await expect(heldEmoji).toBeEnabled()
      await heldEmoji.click()
      await expect(heldEmoji).toHaveCount(0)
      await react.click()
      await page.getByRole("button", { name: "🌭", exact: true }).click()
      await expect(heldEmoji).toBeEnabled()
      await expect(react).toBeEnabled()
      await react.click()
      await page.getByRole("button", { name: "📗", exact: true }).click()
      await expect(section.getByRole("button", { name: "📗 1", pressed: true })).toBeVisible()
      await expect(section.getByRole("button", { name: "🌭 1", pressed: true })).toBeVisible()
    } finally {
      slowReaction.resolve()
    }
    await expect(section.getByRole("button", { name: "🌭 1", pressed: true })).toBeEnabled()
    await expect(section.getByRole("button", { name: "📗 1", pressed: true })).toBeEnabled()
    await expect
      .poll(
        async () =>
          (await sql("select count(*)::int as count from post_reaction where post_id=$1", [id])).rows[0]?.count
      )
      .toBe(2)
    await expect(section.getByRole("button", { name: "🌭 1", pressed: true })).toBeEnabled()
    await page.reload()
    await expect(section.getByRole("button", { name: "🌭 1", pressed: true })).toBeVisible()
    await expect(section.getByRole("button", { name: "📗 1", pressed: true })).toBeVisible()
    await section.getByRole("button", { name: "📗 1", pressed: true }).click()
    await expect(section.getByRole("button", { name: "📗 1" })).toHaveCount(0)
    await expect(section.getByRole("button", { name: "🌭 1", pressed: true })).toBeVisible()
    const composer = page.getByRole("form", { name: "Comment composer" })
    const input = composer.getByRole("textbox", { name: "Write a comment" })
    await expect(input.locator("p").first()).toHaveAttribute("data-placeholder", `Comment as ${author.name}`)
    await expect(page.getByRole("article").first().locator("time").first()).toHaveText("Just now")
    await expect(page.getByRole("article").first().locator("time").first()).toHaveAttribute("title", /.+/)
    const delayedComment = Promise.withResolvers<void>()
    await page.route(`**/api/v1/discussions/posts/${id}/comments`, async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      await delayedComment.promise
      await route.continue()
    })
    try {
      await input.fill("Coming along")
      await composer.getByRole("button", { name: "Post comment" }).click()
      const pending = section.locator('[data-comment-pending="pending"]')
      await expect(pending).toContainText("Coming along")
      await expect(pending.locator("img")).toHaveAttribute("src", `${E2E_ORIGIN}${avatarPath}?size=small`)
      await expect(pending.locator('[data-slot="avatar-fallback"]')).toHaveCount(0)
      await expect(section.getByText("No comments yet")).toHaveCount(0)
      await expect(input).toHaveText("")
      await expect(pending.getByRole("button", { name: "Reply" })).toHaveCount(0)
      expect((await sql("select id from comment where post_id=$1", [id])).rows).toHaveLength(0)
    } finally {
      delayedComment.resolve()
    }
    const comment = section.getByRole("article")
    await expect(comment).toHaveCount(1)
    await expect(comment).toContainText("Coming along")
    await expect(comment.locator("img")).toHaveAttribute("src", `${E2E_ORIGIN}${avatarPath}?size=small`)
    const delayedCommentReaction = Promise.withResolvers<void>()
    await page.route(
      "**/api/v1/discussions/posts/**/reactions",
      async (route) => {
        await delayedCommentReaction.promise
        await route.continue()
      },
      { times: 1 }
    )
    try {
      await commentActions(page, comment)
      await page.getByRole("button", { name: "🍕", exact: true }).click()
      await expect(comment.getByRole("button", { name: "🍕 1", pressed: true })).toBeEnabled()
      await commentActions(page, comment)
      await page.getByRole("button", { name: "❤️", exact: true }).click()
      await expect(comment.getByRole("button", { name: "🍕 1" })).toHaveCount(0)
      await expect(comment.getByRole("button", { name: "❤️ 1", pressed: true })).toBeEnabled()
    } finally {
      delayedCommentReaction.resolve()
    }
    await expect
      .poll(
        async () =>
          (
            await sql("select emoji from comment_reaction where comment_id=(select id from comment where post_id=$1)", [
              id
            ])
          ).rows[0]?.emoji
      )
      .toBe("❤️")
    // The menu makes the background region inert, so keep a DOM locator for the touchend.
    const text = page.locator("[data-comment-hold]").filter({ hasText: "Coming along" })
    await text.evaluate((element) => {
      const touch = (y: number) => new Touch({ identifier: 1, target: element, clientX: 20, clientY: y })
      element.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [touch(100)] }))
      element.dispatchEvent(new TouchEvent("touchmove", { bubbles: true, touches: [touch(145)] }))
      element.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [] }))
    })
    // Wait longer than the hold delay, then verify moving cancelled it.
    await page.waitForTimeout(550)
    await expect(page.getByRole("dialog", { name: "Comment actions" })).toHaveCount(0)
    await text.evaluate((element) => {
      const bounds = element.getBoundingClientRect()
      const point = new Touch({ identifier: 2, target: element, clientX: bounds.x + 5, clientY: bounds.y + 5 })
      element.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [point] }))
    })
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible()
    await text.evaluate(
      (element) => {
        element.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [] }))
      },
      undefined,
      { timeout: 5_000 }
    )
    await page.getByRole("button", { name: "Edit", exact: true }).click()
    await expect(comment.getByRole("button", { name: "Reply", exact: true })).toHaveCount(0)
    await expect(comment.getByRole("button", { name: "Comment actions" })).toHaveCount(0)
    await expect(comment.getByRole("button", { name: "React", exact: true })).toHaveCount(0)
    await expect(react).toBeDisabled()
    await expect(input).toBeDisabled()
    const delayedEdit = Promise.withResolvers<void>()
    await page.route(`**/api/v1/discussions/posts/${id}/comments/**`, async (route) => {
      if (route.request().method() === "PATCH") await delayedEdit.promise
      await route.continue()
    })
    try {
      await comment.getByRole("textbox", { name: "Edit comment" }).fill("Bringing a friend")
      await comment.getByRole("button", { name: "Save" }).click()
      await expect(comment).toContainText("Bringing a friend")
      await expect(comment.getByRole("textbox", { name: "Edit comment" })).toHaveCount(0)
      expect((await sql("select text from comment where post_id=$1", [id])).rows[0].text).toBe("Coming along")
    } finally {
      delayedEdit.resolve()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
    await expect(input).toBeEnabled()
    await expect(react.first()).toBeEnabled()
    await expect(comment.getByRole("button", { name: "Comment actions" })).toBeEnabled()
    await expect
      .poll(async () => (await sql("select text from comment where post_id=$1", [id])).rows[0]?.text)
      .toBe("Bringing a friend")
    await comment.getByRole("button", { name: "Comment actions" }).focus()
    await page.keyboard.press("Enter")
    await page
      .getByRole("dialog", { name: "Comment actions" })
      .getByRole("button", { name: "Delete", exact: true })
      .click()
    await page.unroute(`**/api/v1/discussions/posts/${id}/comments/**`)
    const delayedDelete = Promise.withResolvers<void>()
    await page.route(`**/api/v1/discussions/posts/${id}/comments/**`, async (route) => {
      if (route.request().method() === "DELETE") await delayedDelete.promise
      await route.continue()
    })
    const removed = page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" && response.url().includes(`/discussions/posts/${id}/comments/`)
    )
    try {
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
      await expect(comment).toHaveCount(0)
      expect((await sql("select id from comment where post_id=$1", [id])).rows).toHaveLength(1)
    } finally {
      delayedDelete.resolve()
    }
    expect((await removed).ok()).toBeTruthy()
    await sql("update post set status='Draft', published_at=null where id=$1", [id])
    await page.reload()
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
    await expect(section).toHaveCount(0)
  } finally {
    await sql('update "user" set image=$1 where id=$2', [originalAvatar ?? null, author.id])
    await sql("delete from post where id=$1", [id])
  }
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
    await page.setViewportSize({ width: 375, height: 800 })
    await signIn(page, tenor)
    await page.goto(`/events/${eventId}`)
    await page.getByRole("button", { name: "Yes", exact: true }).click()
    await expect(page.getByRole("button", { name: "Message the organiser" })).toBeVisible()
    await expect(page.getByRole("navigation", { name: "Quick access" })).toBeVisible()
    await expect(page.getByRole("region", { name: "Comments" })).toHaveCount(0)
    await page.getByRole("link", { name: "Discussion", exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/events/${eventId}/discussion$`))
    await expect(page.getByRole("navigation", { name: "Quick access" })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Message the organiser" })).toHaveCount(0)
    const discussion = page.getByRole("region", { name: "Comments" })
    await expect(page.getByText("Everyone who can see this event can read your comment.")).toHaveCount(0)
    const composer = page.getByRole("form", { name: "Comment composer" })
    await expect(page.locator("[data-detail-footer]").getByRole("form", { name: "Comment composer" })).toBeVisible()
    await expect
      .poll(async () => {
        const b = await composer.boundingBox()
        return b ? Math.abs(800 - b.y - b.height) : 800
      })
      .toBeLessThan(6)
    await composer.getByRole("textbox", { name: "Write a comment" }).fill("Shall we share a car?")
    await composer.getByRole("button", { name: "Post comment" }).click()
    await expect(discussion.getByRole("article")).toContainText("Shall we share a car?")

    const reader = await reading.newPage()
    await signIn(reader, alto)
    await reader.goto(`/events/${eventId}`)
    await reader.getByRole("link", { name: "Discussion", exact: true }).click()
    const comment = reader.getByRole("article").filter({ hasText: tenor.name }).last()
    await expect(comment).toContainText("Shall we share a car?")
    const readerActions = await commentActions(reader, comment)
    await expect(readerActions.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0)
    await expect(readerActions.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0)
    await readerActions.getByRole("button", { name: "🌭", exact: true }).click()
    await expect(comment.getByRole("button", { name: "🌭 1", pressed: true })).toBeVisible()
    await reader.setViewportSize({ width: 375, height: 800 })
    await (await commentActions(reader, comment)).getByRole("button", { name: "Reply", exact: true }).click()
    await reader.getByRole("textbox", { name: `Reply to ${tenor.name}` }).fill("Yes, plenty of space")
    const heldReply = Promise.withResolvers<void>()
    await reader.route(`**/api/v1/discussions/events/${eventId}/comments`, async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      await heldReply.promise
      await route.continue()
    })
    try {
      await reader.getByRole("button", { name: "Post reply" }).click()
      await expect(reader.locator('[data-comment-pending="pending"]')).toContainText("Yes, plenty of space")
      await expect(reader.getByRole("textbox", { name: "Write a comment" })).toHaveText("")
    } finally {
      heldReply.resolve()
    }
    const replies = reader.getByRole("article").filter({ hasText: "Yes, plenty of space" })
    await expect(replies).toBeVisible()
    await expect(reader.getByRole("button", { name: "Hide replies" })).toHaveCount(0)
    await (await commentActions(reader, replies)).getByRole("button", { name: "Reply", exact: true }).click()
    await reader.getByRole("textbox", { name: `Reply to ${alto.name}` }).fill("Let's meet at the entrance")
    await reader.getByRole("button", { name: "Post reply" }).click()
    const next = reader.getByRole("article").filter({ hasText: "Let's meet at the entrance" })
    await expect(next.getByRole("button", { name: "Comment actions" })).toBeEnabled()
    expect((await replies.boundingBox())?.x).toBe((await next.boundingBox())?.x)
    expect(await reader.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

    await page.reload()
    const original = discussion.getByRole("article").filter({ hasText: "Shall we share a car?" })
    const expansion = discussion.getByRole("button", { name: "Show 2 replies" })
    await expect(expansion).toBeVisible()
    await commentActions(page, original)
    await page.getByRole("button", { name: "Edit", exact: true }).click()
    await expect(expansion).toHaveCount(0)
    await expect(original.getByRole("button", { name: "Reply", exact: true })).toHaveCount(0)
    await original.getByRole("button", { name: "Cancel" }).click()
    await expect(expansion).toBeVisible()
    await expansion.click()
    const existingReply = discussion.getByRole("article").filter({ hasText: "Yes, plenty of space" })
    await expect(existingReply.getByRole("button", { name: "Comment actions" })).toBeEnabled()
    await commentActions(page, original)
    await page.getByRole("button", { name: "Edit", exact: true }).click()
    await expect(existingReply.getByRole("button", { name: "Comment actions" })).toBeDisabled()
    await original.getByRole("button", { name: "Cancel" }).click()
    await expect(existingReply.getByRole("button", { name: "Comment actions" })).toBeEnabled()
    await commentActions(page, original)
    await page
      .getByRole("dialog", { name: "Comment actions" })
      .getByRole("button", { name: "Delete", exact: true })
      .click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
    await expect(discussion.getByText("Comment deleted")).toBeVisible()
    await expect(original).toHaveCount(0)
    await expect(discussion.getByText("Yes, plenty of space")).toBeVisible()
    await expect(discussion.getByText("Let's meet at the entrance")).toBeVisible()
  } finally {
    await reading.close()
    await sql("delete from event where id = $1", [eventId])
    await sql("delete from choir_placement where choir_id = $1", [choirId])
    await sql("delete from choir where group_id = $1", [choirId])
    await sql(`delete from "group" where id = $1`, [choirId])
  }
})

test("a comment survives a failed response and can be retried or restored without duplicates", async ({ page }) => {
  const { author } = fixtures
  const { rows } = await sql(
    "insert into post(title,body,author_id,audience_all,status,published_at,first_published_at) values ($1,$2::jsonb,$3,false,'Published',now(),now()) returning id",
    [randomUUID(), JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }), author.id]
  )
  const id = rows[0].id
  const later = await page.context().newPage()
  const routePath = `**/api/v1/discussions/posts/${id}/comments`
  try {
    await signIn(page, author)
    await page.goto(`/news/${id}`)
    await later.goto(`/news/${id}`)
    const composer = page.getByRole("form", { name: "Comment composer" })
    const input = composer.getByRole("textbox")
    await page.route(routePath, async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      return route.fulfill({ status: 500, json: {} })
    })
    await input.fill("A failed draft")
    await composer.getByRole("button", { name: "Post comment" }).click()
    const failed = page.locator('[data-comment-pending="error"]').filter({ hasText: "A failed draft" })
    await expect(failed).toBeVisible()
    await expect(input).toHaveText("")
    await failed.getByRole("button", { name: "Restore text" }).click()
    await expect(input).toHaveText("A failed draft")
    await expect(failed).toHaveCount(0)
    await page.unroute(routePath)
    const stored = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const failureDelivered = Promise.withResolvers<void>()
    await page.route(routePath, async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      const response = await route.fetch()
      expect(response.ok()).toBeTruthy()
      stored.resolve()
      await release.promise
      // The server committed; simulate the gateway losing its success response. Keep the
      // route registered until Playwright has delivered the replacement response.
      await route.fulfill({ status: 502, json: {} })
      failureDelivered.resolve()
    })
    try {
      await composer.getByRole("button", { name: "Post comment" }).click()
      await stored.promise
      await later.reload()
      await expect(later.getByRole("region", { name: "Comments" }).getByText("A failed draft")).toBeVisible()
      await expect(
        page.getByRole("region", { name: "Comments" }).getByText("A failed draft", { exact: true })
      ).toHaveCount(1)
    } finally {
      release.resolve()
    }
    await failureDelivered.promise
    await page.unroute(routePath)
    const shown = page
      .getByRole("region", { name: "Comments" })
      .getByRole("article")
      .filter({ hasText: "A failed draft" })
    await expect(shown.getByRole("button", { name: "Comment actions" })).toBeEnabled()
    await expect(shown).toHaveCount(1)
    expect((await sql("select id from comment where post_id=$1", [id])).rows).toHaveLength(1)
    await page.route(routePath, async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      return route.fulfill({ status: 500, json: {} })
    })
    await input.fill("Retry this one")
    await composer.getByRole("button", { name: "Post comment" }).click()
    const retry = page.locator('[data-comment-pending="error"]').filter({ hasText: "Retry this one" })
    await expect(retry).toBeVisible()
    const requestId = (await retry.getAttribute("id"))?.replace("pending-comment-", "")
    await page.unroute(routePath)
    await retry.getByRole("button", { name: "Retry", exact: true }).click()
    await expect(
      page.getByRole("article").filter({ hasText: "Retry this one" }).getByRole("button", { name: "Comment actions" })
    ).toBeEnabled()
    expect((await sql("select id from comment where post_id=$1 and text='Retry this one'", [id])).rows).toEqual([
      { id: requestId }
    ])
    const holdQueue = Promise.withResolvers<void>()
    await page.route(routePath, async (route) => {
      if (route.request().method() === "POST") await holdQueue.promise
      await route.continue()
    })
    try {
      await input.fill("First queued")
      await composer.getByRole("button", { name: "Post comment" }).click()
      await expect(input).toHaveText("")
      await expect(input).toBeEnabled()
      await input.fill("Second queued")
      await composer.getByRole("button", { name: "Post comment" }).click()
      await expect(input).toHaveText("")
      await expect(page.locator('[data-comment-pending="pending"]')).toHaveCount(2)
    } finally {
      holdQueue.resolve()
    }
    await expect
      .poll(
        async () =>
          (
            await sql(
              "select count(*)::int as count from comment where post_id=$1 and text in ('First queued','Second queued')",
              [id]
            )
          ).rows[0]?.count
      )
      .toBe(2)
    await expect(page.locator('[data-comment-pending="pending"]')).toHaveCount(0)
  } finally {
    await later.close()
    await sql("delete from post where id=$1", [id])
  }
})

test("large reply threads show the latest ten, append a new reply immediately and only load ten earlier on request", async ({
  page
}) => {
  const { author } = fixtures
  const { rows } = await sql(
    "insert into post(title,body,author_id,audience_all,status,published_at,first_published_at) values ($1,$2::jsonb,$3,false,'Published',now(),now()) returning id",
    [randomUUID(), JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }), author.id]
  )
  const id = rows[0].id
  const root = (
    await sql("insert into comment(post_id,author_id,text) values ($1,$2,'A long thread') returning id", [
      id,
      author.id
    ])
  ).rows[0].id
  await sql(
    "insert into comment(post_id,parent_comment_id,author_id,text,created_at) select $1,$2,$3,'Reply ' || n, now() - interval '1 day' + n * interval '1 second' from generate_series(1,103) n",
    [id, root, author.id]
  )
  try {
    await signIn(page, author)
    await page.goto(`/news/${id}`)
    const discussion = page.getByRole("region", { name: "Comments" })
    await discussion.getByRole("button", { name: "Show 103 replies" }).click()
    await expect(discussion.getByRole("article")).toHaveCount(11)
    await expect(discussion.getByText("Reply 94", { exact: true })).toBeVisible()
    await expect(discussion.getByText("Reply 93", { exact: true })).toHaveCount(0)
    await (
      await commentActions(page, discussion.getByRole("article").filter({ hasText: "A long thread" }))
    )
      .getByRole("button", { name: "Reply", exact: true })
      .click()
    await page.getByRole("form", { name: "Comment composer" }).getByRole("textbox").fill("Newest reply")
    await page.getByRole("button", { name: "Post reply" }).click()
    await expect(
      discussion
        .getByRole("article")
        .filter({ hasText: "Newest reply" })
        .getByRole("button", { name: "Comment actions" })
    ).toBeEnabled()
    // A same-member realtime refresh may already have reconciled the newest page to ten
    // (including the confirmed new reply). It must never fetch the unloaded rest of the thread.
    expect([11, 12]).toContain(await discussion.getByRole("article").count())
    await discussion.getByRole("button", { name: "Show earlier replies" }).click()
    await expect.poll(async () => discussion.getByRole("article").count()).toBeGreaterThanOrEqual(21)
    expect(await discussion.getByRole("article").count()).toBeLessThanOrEqual(22)
    await expect(discussion.getByText("Reply 85", { exact: true })).toBeVisible()
    await expect(discussion.getByText("Newest reply", { exact: true })).toHaveCount(1)
  } finally {
    await sql("delete from post where id=$1", [id])
  }
})
