import { type Browser, expect, type Locator, type Page, test } from "@playwright/test"
import { chooseLocale, fixtures, holdBack, mark, marker, primaryNavigation, signIn, skeletons, sql } from "./support"

const { writer, reader, alto } = fixtures

// Sign-in is rate limited in the stack, so the journeys share each member's one signed-in page.
test.describe.configure({ mode: "serial" })

let writing: Page
let reading: Page
let direct: string

async function signedInPage(browser: Browser, user: { email: string }) {
  const page = await (await browser.newContext()).newPage()
  await signIn(page, user)
  return page
}

test.beforeAll(async ({ browser }) => {
  writing = await signedInPage(browser, writer)
  reading = await signedInPage(browser, reader)
})

test.afterAll(async () => {
  await writing.context().close()
  await reading.context().close()
})

const realtime = Boolean(process.env.REDIS_URL || process.env.E2E_STACK)

/**
 * A Message in the open timeline, leaving out the toast that may repeat its text and the inbox
 * beside the conversation, whose region shares the timeline's name.
 */
const timelineMessage = (page: Page, text: string) =>
  page.locator("section[data-full-screen]").getByRole("region", { name: "Messages" }).getByText(text, { exact: true })

const messagesLink = (page: Page) => primaryNavigation(page).getByRole("link", { name: /^Messages/ })

async function send(page: Page, text: string) {
  await page.getByLabel("Message", { exact: true }).fill(text)
  await page.getByRole("button", { name: "Send message" }).click()
}

async function select(dialog: Locator, user: { name: string; username: string }) {
  await dialog.getByLabel("Search members").fill(user.username)
  await dialog.getByRole("button", { name: new RegExp(user.username) }).click()
}

test(
  "a member starts a Direct Conversation from a profile, and the unread badge clears once it is read",
  { tag: "@smoke" },
  async () => {
    const opening = `Can you sing T2 on Sunday? ${Date.now()}`
    await reading.goto("/")
    await mark(reading)

    await writing.goto(`/members/${reader.id}`)
    await writing.getByRole("button", { name: "Message" }).click()
    const dialog = writing.getByRole("dialog")
    await dialog.getByRole("button", { name: "Start conversation" }).click()
    await expect(writing).toHaveURL(/\/messages\/[0-9a-f-]+$/)
    direct = new URL(writing.url()).pathname
    const sent = writing.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith(`/conversations/${direct.split("/").at(-1)}/messages`)
    )
    await send(writing, opening)
    expect((await sent).ok()).toBe(true)
    await expect(timelineMessage(writing, opening)).toBeVisible()

    // Without Redis nothing is pushed to the open page; opening it again reads the new state.
    if (!realtime) await reading.reload()
    await expect(messagesLink(reading)).toContainText("1 unread", { timeout: 20_000 })
    if (!realtime) await mark(reading)
    await messagesLink(reading).click()
    const row = reading.getByRole("listitem").filter({ hasText: opening })
    await expect(row.getByText("1 unread")).toBeVisible()

    await row.getByRole("link").click()
    await expect(timelineMessage(reading, opening)).toBeVisible()
    await expect(messagesLink(reading)).not.toContainText("unread")
    await reading
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Messages" })
      .click()
    await expect(row).toBeVisible()
    await expect(row.getByText(/unread/)).toHaveCount(0)
    expect(await marker(reading)).toBe("same document")
  }
)

test("the direct inbox row uses the existing thumbnail or the counterpart's initials", async () => {
  const path = `/api/v1/members/${reader.id}/avatar/${crypto.randomUUID()}`
  const origin = new URL(writing.url()).origin
  const old = (await sql('select image from "user" where id = $1', [reader.id])).rows[0]?.image ?? null
  const row = writing.locator(`a[href="${direct}"]`)
  await writing.route(
    (url) => url.pathname === path,
    (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="purple"/></svg>'
      })
  )
  try {
    await sql('update "user" set image = $1 where id = $2', [`${origin}${path}`, reader.id])
    await writing.goto("/messages")
    const avatar = row.locator('[data-slot="avatar"]')
    const thumbnail = avatar.locator("img")
    await expect(thumbnail).toHaveAttribute("src", `${origin}${path}?size=small`)
    await expect
      .poll(() => thumbnail.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0))
      .toBe(true)
    await expect(avatar.locator('[data-slot="avatar-fallback"]')).toHaveCount(0)
    await sql('update "user" set image = null where id = $1', [reader.id])
    await writing.reload()
    await expect(avatar.locator("img")).toHaveCount(0)
    const parts = reader.name.split(/\s+/u)
    await expect(avatar.locator('[data-slot="avatar-fallback"]')).toHaveText(
      [parts[0]?.[0], parts.length > 1 ? parts.at(-1)?.[0] : undefined].filter(Boolean).join("").toLocaleUpperCase()
    )
  } finally {
    await sql('update "user" set image = $1 where id = $2', [old, reader.id])
    await writing.unrouteAll()
  }
})

test("a likely Conversation is read ahead without marking it as read, and opens without waiting", async () => {
  const text = `Read ahead ${Date.now()}`
  const readPath = `/api/v1${direct.replace("/messages", "/conversations")}`
  const row = reading.getByRole("listitem").filter({ hasText: text })
  await writing.goto(direct)
  await send(writing, text)
  await expect(timelineMessage(writing, text)).toBeVisible()

  const readAhead = reading.waitForResponse((response) => new URL(response.url()).pathname === readPath)
  await reading.goto("/")
  await (await readAhead).finished()
  await messagesLink(reading).click()
  await expect(row.getByText("1 unread")).toBeVisible()

  let answer = await holdBack(reading, readPath)
  await row.getByRole("link").click()
  await expect(timelineMessage(reading, text)).toBeVisible()
  await expect(skeletons(reading)).toHaveCount(0)
  await expect(row.getByText(/unread/)).toHaveCount(0)
  answer()

  // Before the Conversation is read, its page already shows whose it is.
  answer = await holdBack(reading, readPath)
  await reading.goto("/messages")
  await row.getByRole("link").click()
  const opening = reading.locator("section[data-full-screen][aria-busy=true]")
  await expect(opening.getByText(writer.name)).toBeVisible()
  answer()
  await expect(timelineMessage(reading, text)).toBeVisible()
  await expect(opening).toHaveCount(0)
})

test("a phone swipes right to reply and left to reveal individual timestamps", async () => {
  const viewport = reading.viewportSize()
  const touch = await reading.context().newCDPSession(reading)
  try {
    await writing.goto(direct)
    const second = `A second message with its own timestamp ${Date.now()}`
    await send(writing, second)
    await expect(timelineMessage(writing, second)).toBeVisible()
    // Ensure a date divider inside the moving-message list, not only the first above it.
    await sql(`update message set sent_at = now() - interval '2 days' where conversation_id = $1 and sequence = 1`, [
      direct.split("/").at(-1)
    ])
    await reading.setViewportSize({ width: 390, height: 844 })
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 })
    await reading.goto(direct)
    const ownText = `My reply has a timestamp ${Date.now()}`
    await send(reading, ownText)
    const own = reading.locator('[data-align="end"] [data-slot="message-content"]').filter({ hasText: ownText })
    await expect(own.locator("time.sr-only")).toBeAttached()
    const bubble = reading.locator('[data-align="start"] [data-swipe-to-reply]').last()
    await expect(bubble).toBeVisible()
    async function point() {
      await bubble.scrollIntoViewIfNeeded()
      const box = await bubble.boundingBox()
      if (!box) throw new Error("Message has no bounds")
      return { x: Math.max(30, box.x + Math.min(box.width / 2, 70)), y: box.y + box.height / 2 }
    }
    const gesture = async (dx: number, dy: number) => {
      const { x, y } = await point()
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x + dx / 2, y: y + dy / 2 }]
      })
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx, y: y + dy }] })
      if (dx >= 44) {
        await expect(bubble.locator("[data-swipe-bubble]")).not.toHaveCSS("transform", "none")
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    }
    const cancel = reading.getByRole("button", { name: "Cancel reply" })
    await gesture(18, 0)
    await expect(cancel).toHaveCount(0)
    await gesture(0, -65)
    await expect(cancel).toHaveCount(0)
    await gesture(65, 0)
    await expect(cancel).toBeVisible()
    await expect(reading.getByLabel("Message", { exact: true })).toBeFocused()
    await cancel.click()
    await expect(cancel).toHaveCount(0)

    // Left reveals everyone's times, but only the sent bubbles need to move out of their way.
    const track = reading.locator('[data-slot="message-scroller-content"]')
    const timestamps = track.locator("[data-swipe-timestamp]")
    await expect(timestamps.last()).toHaveCSS("opacity", "0")
    expect(await timestamps.count()).toBeGreaterThanOrEqual(2)
    const timestamp = bubble.locator("xpath=ancestor::*[@data-slot='message']").locator("[data-swipe-timestamp]")
    const ownTimestamp = own.locator('xpath=ancestor::*[@data-slot="message"]').locator("[data-swipe-timestamp]")
    const day = track.locator("[data-day-divider]").first()
    const { y } = await point()
    const beforeTime = await timestamp.boundingBox()
    const beforeOwnTime = await ownTimestamp.boundingBox()
    const beforeReceived = await bubble.boundingBox()
    const beforeSent = await own.boundingBox()
    const beforeDay = await day.boundingBox()
    if (!beforeTime || !beforeOwnTime || !beforeReceived || !beforeSent || !beforeDay)
      throw new Error("Missing timeline bounds")
    const x = 195
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - 85, y }] })
    await expect(track).toHaveAttribute("data-timestamps-dragging", "")
    await expect(timestamp).toHaveCSS("opacity", "1")
    await expect(timestamp).toBeInViewport({ ratio: 0.9 })
    expect((await timestamp.boundingBox())?.x).toBeLessThan(beforeTime.x - 50)
    expect((await ownTimestamp.boundingBox())?.x).toBeLessThan(beforeOwnTime.x - 50)
    expect((await own.boundingBox())?.x).toBeLessThan(beforeSent.x - 50)
    expect((await bubble.boundingBox())?.x).toBeCloseTo(beforeReceived.x, 1)
    expect((await day.boundingBox())?.x).toBeCloseTo(beforeDay.x, 1)
    await expect(cancel).toHaveCount(0)
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect(track).not.toHaveAttribute("data-timestamps-dragging", "")
    await expect(timestamp).toHaveCSS("opacity", "0")
    await expect.poll(async () => (await own.boundingBox())?.x).toBeCloseTo(beforeSent.x, 1)
    await expect(cancel).toHaveCount(0)

    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await point()] })
    const picker = reading
      .locator('[data-slot="popover-content"]')
      .filter({ has: reading.getByRole("button", { name: "🍕", exact: true }) })
    await expect(picker).toBeVisible()
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect(picker).toBeVisible()
    const expectedText = await bubble.locator("[data-swipe-bubble] p").innerText()
    await reading.context().grantPermissions(["clipboard-read", "clipboard-write"])
    await picker.getByRole("button", { name: "Copy", exact: true }).click()
    await expect(picker).toBeHidden()
    expect(await reading.evaluate(() => navigator.clipboard.readText())).toBe(expectedText)
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await point()] })
    await expect(picker).toBeVisible()
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await picker.getByRole("button", { name: "Reply", exact: true }).click()
    await expect(cancel).toBeVisible()
    await cancel.click()
    await expect(cancel).toHaveCount(0)
  } finally {
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: false })
    await touch.detach()
    if (viewport) await reading.setViewportSize(viewport)
  }
})

test("loading a conversation on a phone keeps the fullscreen chat instead of flashing the inbox", async () => {
  const originalViewport = reading.viewportSize()
  await reading.setViewportSize({ width: 390, height: 844 })
  const inboxPath = (url: URL) => url.pathname === "/api/v1/conversations"
  const conversationPath = (url: URL) => url.pathname === `/api/v1${direct.replace("/messages", "/conversations")}`
  const inboxReady = Promise.withResolvers<void>()
  const conversationReady = Promise.withResolvers<void>()
  await reading.route(inboxPath, async (route) => {
    await inboxReady.promise
    await route.continue()
  })
  await reading.route(conversationPath, async (route) => {
    await conversationReady.promise
    await route.continue()
  })
  try {
    await reading.goto(direct)
    const loading = reading.locator("section[data-full-screen][aria-busy=true]")
    await expect(loading).toBeVisible()
    await expect(loading.locator("[data-slot=skeleton]").first()).toBeVisible()
    const topBar = reading.locator("[data-conversation-top-bar]")
    await expect(topBar).toHaveCSS("padding-top", "12px")
    await expect
      .poll(() => topBar.evaluate((element) => getComputedStyle(element, "::before").backgroundImage))
      .toContain("linear-gradient")
    await expect(reading.getByRole("heading", { level: 1, name: "Messages" })).toBeHidden()
    await expect(reading.getByRole("navigation", { name: "Quick access" })).toBeHidden()
    inboxReady.resolve()
    await expect(loading).toBeVisible()
    conversationReady.resolve()
    await expect(reading.getByLabel("Message", { exact: true })).toBeVisible()
    await expect(loading).toHaveCount(0)
    await expect(topBar).toHaveCSS("padding-top", "12px")
    await expect
      .poll(() => topBar.evaluate((element) => getComputedStyle(element, "::before").backgroundImage))
      .toContain("linear-gradient")
    const back = reading.getByRole("link", { name: "Back to messages" })
    await expect(back).toHaveCSS("pointer-events", "auto")
    await expect(back).toHaveCSS("backdrop-filter", "none")
  } finally {
    inboxReady.resolve()
    conversationReady.resolve()
    await reading.unroute(inboxPath)
    await reading.unroute(conversationPath)
    if (originalViewport) await reading.setViewportSize(originalViewport)
  }
})

test("two members exchange Messages live", async () => {
  test.skip(!realtime, "Real-time delivery needs Redis (REDIS_URL).")
  const connected = reading.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/realtime/events" && response.status() === 200
  )
  await reading.goto(direct)
  await connected
  await writing.goto(direct)
  await mark(reading)
  await mark(writing)

  const question = `Which entrance? ${Date.now()}`
  await send(writing, question)
  await expect(timelineMessage(reading, question)).toBeVisible({ timeout: 20_000 })
  const originalViewport = reading.viewportSize()
  await reading.setViewportSize({ width: 390, height: 844 })
  const timeline = reading.locator('[data-slot="message-scroller-content"]')
  await expect(timeline).toHaveCSS("padding-left", "8px")
  await expect(timeline).toHaveCSS("padding-right", "8px")
  await expect(timelineMessage(reading, question)).toHaveCSS("font-size", "16px")
  const bubble = (page: Page) => page.locator('[data-slot="message"]').filter({ hasText: question })
  await expect(bubble(reading).locator("[data-sender-avatar]")).toBeVisible()
  const quickReaction = bubble(reading).locator("[data-message-quick-reaction]")
  await expect(quickReaction.getByRole("button", { name: "React", exact: true })).toBeVisible()
  await expect(quickReaction.getByRole("button", { name: "React", exact: true })).toHaveCSS("opacity", "1")
  await expect(bubble(writing).locator("[data-message-quick-reaction]")).toHaveCount(0)
  await expect(reading.locator("[data-message-quick-reaction]")).toHaveCount(1)
  await expect(bubble(writing).locator("[data-sender-avatar]")).toHaveCount(0)
  await expect(bubble(reading).locator("[data-message-bubble]")).toHaveCSS("border-top-width", "0px")
  const receipt = bubble(writing).getByRole("button", { name: "Read", exact: true })
  await expect(receipt).toBeVisible()
  await expect(receipt.locator('[data-slot="avatar"]')).toHaveCount(1)
  await receipt.click()
  await expect(writing.locator('[data-slot="popover-content"]').getByText(reader.name, { exact: true })).toBeVisible()
  await receipt.click()
  await bubble(reading).getByRole("button", { name: "React", exact: true }).click()
  // Someone else's reaction arrives while the menu is open, which must not close it.
  await bubble(writing).getByRole("button", { name: "React", exact: true }).click()
  await writing.getByRole("button", { name: "🍕", exact: true }).click()
  await expect(bubble(reading).getByText("🍕 1")).toBeVisible()
  await reading.getByRole("button", { name: "🌭", exact: true }).click()
  await expect(bubble(reading).getByRole("button", { name: "🌭 1", pressed: true })).toBeVisible()
  await expect(bubble(writing).getByRole("button", { name: "🌭 1", pressed: false })).toBeVisible()
  for (const page of [reading, writing]) {
    const reactions = bubble(page).locator("[data-message-reactions]")
    await expect(reactions).toBeVisible()
    // CSSOM may report the logical equivalent "flow-end" rather than "flex-end".
    // Check the visible alignment against the row it belongs to instead.
    await expect
      .poll(() =>
        reactions.evaluate((element) =>
          Math.abs(
            element.getBoundingClientRect().right -
              (element.parentElement?.getBoundingClientRect().right ?? Number.POSITIVE_INFINITY)
          )
        )
      )
      .toBeLessThanOrEqual(1)
  }
  await bubble(reading).getByRole("button", { name: "Reply", exact: true }).click()
  await expect(reading.getByText("Replying to")).toBeVisible()
  await expect(reading.getByRole("textbox", { name: "Message", exact: true })).toBeFocused()
  const answer = `The north one ${Date.now()}`
  await reading.getByLabel("Message", { exact: true }).fill(answer)
  await expect(writing.getByText(/is typing…/)).toBeVisible()
  await reading.getByRole("button", { name: "Send message" }).click()
  await expect(writing.getByText(/is typing…/)).toHaveCount(0)
  await expect(reading.locator("[data-message-quick-reaction]")).toHaveCount(0)
  await reading.getByRole("button", { name: question }).click()
  await expect(reading.locator('[data-slot="message"]:focus')).toContainText(question)
  if (originalViewport) await reading.setViewportSize(originalViewport)
  await expect(timelineMessage(writing, answer)).toBeVisible({ timeout: 20_000 })
  // A reply that arrives while the writer is at the bottom stays there: no room is left to scroll past it.
  await expect(writing.locator("[data-message-scroller-spacer]")).toBeHidden()
  await expect(timelineMessage(writing, answer)).toBeInViewport()

  expect(await marker(reading)).toBe("same document")
  expect(await marker(writing)).toBe("same document")
})

test("a Message shows while it is sent, and a failed one can be sent again under the same key", async () => {
  await writing.goto(direct)
  const first = `Bring the folder ${Date.now()}`
  const second = `And the pencil ${Date.now()}`
  const messagesPath = `/api/v1${direct.replace("/messages", "/conversations")}/messages`
  const unsent = writing.locator('[data-slot="message"]').filter({ hasText: first })
  const field = writing.getByLabel("Message", { exact: true })
  const keys: string[] = []
  const reachesApi = Promise.withResolvers<void>()
  await writing.route(
    (url) => url.pathname === messagesPath,
    async (route) => {
      const body = route.request().postDataJSON() as { idempotencyKey: string; text: string }
      if (body.text === first) keys.push(body.idempotencyKey)
      await reachesApi.promise
      if (keys.length === 1 && body.text === first) await route.abort()
      else await route.continue()
    }
  )

  await send(writing, first)
  await expect(unsent.getByText("Sending…")).toBeAttached()
  await expect(field).toHaveText("")
  await expect(field).toBeFocused()
  // The next one waits for the first, so they keep their order.
  await send(writing, second)
  await expect(timelineMessage(writing, second)).toBeVisible()
  reachesApi.resolve()

  await expect(unsent.getByRole("alert")).toHaveText("Failed. Please try again.")
  await expect(timelineMessage(writing, second)).toHaveCount(1)
  await unsent.getByRole("button", { name: "Try again" }).click()
  await expect(unsent.getByText(/^Sent /)).toBeAttached()
  await expect(unsent.getByRole("alert")).toHaveCount(0)
  await expect(timelineMessage(writing, first)).toHaveCount(1)
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
  await writing.unrouteAll()
  await writing.reload()
  await expect(timelineMessage(writing, first)).toHaveCount(1)
  await expect(timelineMessage(writing, second)).toHaveCount(1)
})

test("rapid local sends look sent immediately, keep their order and animate only once", async () => {
  const viewport = writing.viewportSize()
  await writing.setViewportSize({ width: 390, height: 844 })
  await writing.goto(direct)
  const first = `Queued first ${Date.now()}`
  const second = `Queued second ${Date.now()}`
  const path = `/api/v1${direct.replace("/messages", "/conversations")}/messages`
  const release = Promise.withResolvers<void>()
  const requests: string[] = []
  await writing.route(
    (url) => url.pathname === path,
    async (route) => {
      const body = route.request().postDataJSON() as { text: string }
      requests.push(body.text)
      await release.promise
      await route.continue()
    }
  )
  const row = (text: string) =>
    writing.locator('[data-slot="message"]').filter({ has: writing.getByText(text, { exact: true }) })
  const arrival = (text: string) => row(text).locator("[data-message-arrival]")
  try {
    await send(writing, first)
    await expect(row(first).getByText("Sending…")).toBeAttached()
    await expect(arrival(first)).toHaveCSS("opacity", "1")
    await expect(arrival(first)).not.toHaveCSS("animation-name", "none")
    await expect.poll(() => requests).toEqual([first])
    await expect(writing.getByLabel("Message", { exact: true })).toHaveText("")

    // A second write is visible even while the first HTTP call is held. It is queued behind the first.
    await writing.emulateMedia({ reducedMotion: "reduce" })
    await send(writing, second)
    await expect(row(second).getByText("Sending…")).toBeAttached()
    await expect(arrival(second)).toHaveCSS("opacity", "1")
    await expect(arrival(second)).toHaveCSS("animation-name", "none")
    expect(requests).toEqual([first])
    await expect(row(first)).toHaveCount(1)
    await expect(row(second)).toHaveCount(1)
    expect(
      await row(first).evaluate((element, text) => {
        const next = [...document.querySelectorAll('[data-slot="message"]')].find((item) =>
          item.textContent?.includes(text)
        )
        return next ? Boolean(element.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING) : false
      }, second)
    ).toBe(true)

    // A pending row is already known when the conversation is opened again; it must not replay.
    await writing.getByRole("link", { name: "Back to messages" }).click()
    await writing.locator(`a[href="${direct}"]`).click()
    await expect(row(first).getByText("Sending…")).toBeAttached()
    await expect(row(second).getByText("Sending…")).toBeAttached()
    await expect(writing.locator("[data-message-arrival]")).toHaveCount(0)
    release.resolve()

    await expect(row(first).getByText(/^Sent /)).toBeAttached()
    await expect(row(second).getByText(/^Sent /)).toBeAttached()
    await expect(row(first)).toHaveCount(1)
    await expect(row(second)).toHaveCount(1)
    expect(requests).toEqual([first, second])
    await expect(writing.locator("[data-message-arrival]")).toHaveCount(0)
    expect(
      await row(first).evaluate((element, text) => {
        const next = [...document.querySelectorAll('[data-slot="message"]')].find((item) =>
          item.textContent?.includes(text)
        )
        return next ? Boolean(element.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING) : false
      }, second)
    ).toBe(true)
    await writing.reload()
    await expect(row(first)).toHaveCount(1)
    await expect(row(second)).toHaveCount(1)
    await expect(writing.locator("[data-message-arrival]")).toHaveCount(0)
  } finally {
    release.resolve()
    await writing.unrouteAll()
    await writing.emulateMedia({ reducedMotion: "no-preference" })
    if (viewport) await writing.setViewportSize(viewport)
  }
})

test("a Message that was stored although its answer was lost is not shown twice", async () => {
  await writing.goto(direct)
  const text = `Lost answer ${Date.now()}`
  const messagesPath = `/api/v1${direct.replace("/messages", "/conversations")}/messages`
  await writing.route(
    (url) => url.pathname === messagesPath,
    async (route) => {
      await route.fetch()
      await route.abort()
    },
    { times: 1 }
  )
  await send(writing, text)
  const message = writing.locator('[data-slot="message"]').filter({ hasText: text })
  // With live updates the stored Message replaces the failed one by itself.
  if (!realtime) await message.getByRole("button", { name: "Try again" }).click()
  await expect(message.getByText(/^Sent /)).toBeAttached({ timeout: 20_000 })
  await expect(message).toHaveCount(1)
  await expect(message.getByRole("alert")).toHaveCount(0)
  await writing.unrouteAll()
})

test("a reaction shows before it is saved, and is undone when saving fails", async () => {
  await writing.goto(direct)
  const message = writing.locator('[data-slot="message"]').last()
  const answer = Promise.withResolvers<void>()
  await writing.route("**/reaction", async (route) => {
    await answer.promise
    await route.abort()
  })
  await message.getByRole("button", { name: "React", exact: true }).click()
  await writing.getByRole("button", { name: "📗", exact: true }).click()
  await expect(message.getByRole("button", { name: "📗 1", pressed: true })).toBeVisible()
  answer.resolve()
  await expect(message.getByRole("alert")).toHaveText("Could not save your change. Try again.")
  await expect(message.getByRole("button", { name: "📗 1" })).toHaveCount(0)
  await writing.unrouteAll()
})

test("older Messages load above the newest ones, and the member keeps their place", async () => {
  const stamp = Date.now()
  const earlier = `Earlier ${stamp}`
  // One Message, then a full page of newer ones, so the earlier one starts behind "Load older".
  await writing.goto(direct)
  await writing.evaluate(
    async ({ path, texts }) => {
      for (const text of texts) {
        const response = await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text, idempotencyKey: crypto.randomUUID() })
        })
        if (!response.ok) throw new Error(`Sending "${text}" failed with ${response.status}`)
      }
    },
    {
      path: `/api/v1${direct.replace("/messages", "/conversations")}/messages`,
      texts: [earlier, ...Array.from({ length: 50 }, (_, index) => `Part ${index + 1} ${stamp}`)]
    }
  )

  // Older pages once had addresses of their own (`?before=`); one now opens the newest Messages.
  await reading.goto(`${direct}?before=5`)
  await expect(reading).toHaveURL((url) => url.pathname === direct && url.search === "")
  await expect(timelineMessage(reading, `Part 50 ${stamp}`)).toBeVisible()
  await expect(timelineMessage(reading, earlier)).toHaveCount(0)
  await expect(messagesLink(reading)).not.toContainText("unread")

  // A failed load says so and leaves the loaded Messages; the button tries again.
  const timeline = reading.locator("section[data-full-screen]").getByRole("region", { name: "Messages" })
  const loadOlder = timeline.getByRole("button", { name: "Load older messages" })
  const olderPage = (url: URL) =>
    url.pathname === `/api/v1${direct.replace("/messages", "/conversations")}` && url.searchParams.has("before")
  await reading.route(olderPage, (route) => route.abort())
  await loadOlder.click()
  await expect(timeline.getByRole("alert")).toHaveText("Older messages couldn’t be loaded. Please try again.")
  await expect(timelineMessage(reading, `Part 50 ${stamp}`)).toBeVisible()
  await reading.unroute(olderPage)
  await loadOlder.click()
  await expect(timelineMessage(reading, earlier)).toBeAttached()
  await expect(timeline.getByRole("alert")).toHaveCount(0)

  // Open it again to check the member keeps their place.
  await reading.reload()
  await expect(timelineMessage(reading, earlier)).toHaveCount(0)
  await mark(reading)

  // Scrolling up slowly loads older Messages without the button, before the reader reaches the top.
  // The page is held until the first loaded Message's position is measured, to check it stays put
  // once the older ones arrive above it.
  const { promise: held, resolve: release } = Promise.withResolvers<void>()
  let requested = false
  await reading.route(olderPage, async (route) => {
    requested = true
    await held
    await route.continue()
  })
  await timeline.hover()
  await expect
    .poll(async () => {
      if (!requested) await reading.mouse.wheel(0, -150)
      return requested
    })
    .toBe(true)
  expect(await timeline.evaluate((viewport) => viewport.scrollTop)).toBeGreaterThan(0)
  const first = timelineMessage(reading, `Part 1 ${stamp}`)
  const top = (await first.boundingBox())?.y ?? Number.NaN
  release()
  await expect(timelineMessage(reading, earlier)).toBeAttached()
  await expect.poll(async () => Math.abs(((await first.boundingBox())?.y ?? Number.NaN) - top)).toBeLessThan(2)
  await reading.unroute(olderPage)
  expect(new URL(reading.url()).search).toBe("")
  expect(await marker(reading)).toBe("same document")

  if (realtime) {
    // A new Message arrives at the bottom; the older ones stay loaded above.
    const latest = `Part 51 ${stamp}`
    await send(writing, latest)
    await expect(timelineMessage(reading, latest)).toBeAttached({ timeout: 20_000 })
    await expect(timelineMessage(reading, earlier)).toBeAttached()
    await expect(messagesLink(reading)).not.toContainText("unread")
  }

  // A reply to a Message that isn't loaded: pressing the quote loads back to it.
  const reply = `Answering the earlier one ${stamp}`
  await reading
    .locator('[data-slot="message"]')
    .filter({ has: reading.getByText(earlier, { exact: true }) })
    .getByRole("button", { name: "Reply", exact: true })
    .click()
  await expect(reading.getByText(`Replying to ${writer.name}`, { exact: true })).toBeVisible()
  await send(reading, reply)
  await expect(timelineMessage(reading, reply)).toBeVisible()
  await expect(
    reading
      .locator('[data-slot="message"]')
      .filter({ hasText: reply })
      .getByText(`You replied to ${writer.name}`, { exact: true })
  ).toBeVisible()
  await reading.reload()
  await expect(timelineMessage(reading, reply)).toBeVisible()
  await expect(reading.locator('[data-slot="message"]').getByText(`Part 1 ${stamp}`, { exact: true })).toHaveCount(0)
  await timeline.getByRole("button", { name: earlier }).click()
  const original = reading.locator('[data-slot="message"]:focus')
  await expect(original).toContainText(earlier)
  await expect(original).toBeInViewport()
})

test("a member who leaves a Group Conversation keeps the history up to leaving, read-only", async () => {
  const name = `Basses ${Date.now()}`
  await writing.goto("/messages")
  await writing.getByRole("button", { name: "Start a conversation" }).click()
  const dialog = writing.getByRole("dialog")
  await select(dialog, reader)
  await select(dialog, alto)
  await dialog.getByLabel("Group name").fill(name)
  await dialog.getByRole("button", { name: "Create group" }).click()
  await expect(writing.getByRole("heading", { level: 2, name })).toBeVisible()
  const group = new URL(writing.url()).pathname
  await send(writing, "First in group")
  await send(writing, "Before leaving")
  await expect(timelineMessage(writing, "Before leaving")).toBeVisible()

  await reading.goto(group)
  await expect(timelineMessage(reading, "Before leaving")).toBeVisible()
  const groupFirst = reading.locator('[data-slot="message"]').filter({ hasText: "First in group" })
  const groupLast = reading.locator('[data-slot="message"]').filter({ hasText: "Before leaving" })
  await expect(groupFirst.locator("[data-sender-avatar]")).toHaveCount(0)
  await expect(groupFirst.locator("[data-message-quick-reaction]")).toHaveCount(0)
  await expect(groupLast.locator("[data-message-quick-reaction]")).toBeVisible()
  await expect(groupLast.locator("[data-sender-avatar]")).toBeVisible()
  await expect(groupFirst.getByText(writer.name, { exact: true })).toBeVisible()
  await expect(groupLast.getByText(writer.name, { exact: true })).toHaveCount(0)
  const author = await groupFirst.getByText(writer.name, { exact: true }).boundingBox()
  const firstText = await timelineMessage(reading, "First in group").boundingBox()
  const firstBubble = await groupFirst.locator("[data-message-bubble]").boundingBox()
  const lastBubble = await groupLast.locator("[data-message-bubble]").boundingBox()
  const avatar = await groupLast.locator("[data-sender-avatar]").boundingBox()
  expect(author).not.toBeNull()
  expect(firstText).not.toBeNull()
  expect(firstBubble).not.toBeNull()
  expect(lastBubble).not.toBeNull()
  expect(avatar).not.toBeNull()
  if (!author || !firstText || !firstBubble || !lastBubble || !avatar) throw new Error("Missing group layout")
  // The label starts at the inner bubble padding, while the avatar bottoms out with the final bubble.
  expect(author.x + 12).toBeCloseTo(firstText.x, 0)
  expect(firstBubble.x).toBeCloseTo(lastBubble.x, 0)
  expect(avatar.x + avatar.width).toBeLessThan(lastBubble.x)
  expect(avatar.y + avatar.height).toBeCloseTo(lastBubble.y + lastBubble.height, 0)
  if (realtime) {
    const receipt = writing
      .locator('[data-slot="message"]')
      .filter({ hasText: "Before leaving" })
      .getByRole("button", { name: "Read by 1" })
    await expect(receipt).toBeVisible()
    await expect(receipt.locator('[data-slot="avatar"]')).toHaveCount(1)
    await expect(receipt).toHaveAttribute("aria-expanded", "false")
    await receipt.click()
    await expect(receipt).toHaveAttribute("aria-expanded", "true")
    await expect(writing.getByText(`Read by ${reader.name}`, { exact: true })).toBeVisible()
    await receipt.click()
    await expect(receipt).toHaveAttribute("aria-expanded", "false")
    await timelineMessage(writing, "Before leaving").click()
    await expect(writing.getByText(`Read by ${reader.name}`, { exact: true })).toBeVisible()
    await timelineMessage(writing, "Before leaving").click()
    await expect(receipt).toHaveAttribute("aria-expanded", "false")
  }
  await reading.getByRole("button", { name: "Members and settings" }).click()
  await reading.getByRole("dialog").getByRole("button", { name: "Leave conversation" }).click()
  await reading.getByRole("alertdialog").getByRole("button", { name: "Leave conversation" }).click()
  await expect(
    reading.getByText("You left this conversation. You can read messages sent before you left.")
  ).toBeVisible()
  await expect(reading.getByLabel("Message", { exact: true })).toHaveCount(0)

  await send(writing, "After leaving")
  await expect(timelineMessage(writing, "After leaving")).toBeVisible()
  await reading.reload()
  await expect(timelineMessage(reading, "Before leaving")).toBeVisible()
  await expect(timelineMessage(reading, "After leaving")).toHaveCount(0)
  await reading.goto("/messages")
  const row = reading.getByRole("listitem").filter({ hasText: name })
  await expect(row.getByRole("img", { name: "Group conversation" })).toBeVisible()
  await expect(row).toContainText("Before leaving")
  await row.click()
  await expect(
    reading.getByText("You left this conversation. You can read messages sent before you left.")
  ).toBeVisible()
})

test("a member outside a Conversation gets Page not found, in their own language", async ({ page }) => {
  await signIn(page, alto)
  await chooseLocale(page, "de")

  await page.goto("/messages")
  await expect(page.getByRole("heading", { level: 1, name: "Nachrichten" })).toBeVisible()
  await expect(page.getByText(/Can you sing T2/)).toHaveCount(0)
  await page.goto(direct)
  await expect(page.getByRole("heading", { level: 1, name: "Seite nicht gefunden" })).toBeVisible()
  await page.goto("/messages/not-a-conversation")
  await expect(page.getByRole("heading", { level: 1, name: "Seite nicht gefunden" })).toBeVisible()
})
